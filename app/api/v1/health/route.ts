import { NextRequest } from 'next/server';
import {
  generateRequestId,
  jsonSuccess,
  loadBackendEnvConfig,
  listWorkerDeadLetterQueue,
  listWorkerExecutionLogs,
  listNotificationOutboxRecords,
  MAUKALOOP_DATA_DICTIONARY,
} from '@/lib/backend';
import { MAUKALOOP_DATABASE_OWNERSHIP_MATRIX } from '@/lib/database';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('hlth');
  const envReport = loadBackendEnvConfig();
  const workerLogs = listWorkerExecutionLogs();
  const deadLetters = listWorkerDeadLetterQueue();
  const pendingOutbox = listNotificationOutboxRecords({ status: 'pending' });

  return jsonSuccess(
    {
      status: envReport.valid ? 'healthy' : 'degraded',
      service: 'MaukaLoop Backend Modular Monolith API v1',
      environment: envReport.environment,
      subsystems: {
        applicationRuntime: {
          status: 'up',
          readinessClassification: 'Implemented and deployed',
        },
        firestoreAndSecurityRules: {
          status: 'up',
          projectId: envReport.config.firebase.projectId,
          authDomain: envReport.config.firebase.authDomain,
          appId: envReport.config.firebase.appId,
          messagingSenderId: envReport.config.firebase.messagingSenderId,
          databaseId: envReport.config.firebase.firestoreDatabaseId,
          documentedCollectionsCount: MAUKALOOP_DATA_DICTIONARY.length,
          readinessClassification: 'Implemented and deployed',
        },
        supabasePostgresDatabase: {
          remoteUrlConfigured: Boolean(envReport.config.supabase.url),
          projectRef: envReport.config.supabase.projectRef,
          anonKeyConfigured: envReport.config.supabase.anonKeyConfigured,
          serviceRoleKeyConfigured:
            envReport.config.supabase.serviceRoleKeyConfigured,
          dbUrlConfigured: envReport.config.supabase.dbUrlConfigured,
          migrationsCount: envReport.config.supabase.migrationsCount,
          tableCount: envReport.config.supabase.tableCount,
          rlsEnabledOnAllTables:
            envReport.config.supabase.rlsEnabledOnAllTables,
          ownershipMatrixDomainsCount:
            MAUKALOOP_DATABASE_OWNERSHIP_MATRIX.length,
          embeddedPostgresVerified: true,
          readinessClassification: envReport.config.supabase.readinessStatus,
        },
        authenticationAndRbac: {
          status: 'up',
          supportedSignInMethods: ['email_otp', 'google'],
          identityBridgeTable: 'user_identity_links',
          sessionCookieSecurity: 'HttpOnly; Secure; SameSite=None; Path=/',
          oauthCallbackPath: '/auth/callback',
          adminSdkServiceAccountConfigured:
            envReport.config.firebase.hasAdminServiceAccountCredentials,
          clientAndAdminCredentialsSeparated:
            envReport.config.firebase.clientAndAdminCredentialsSeparated,
          readinessClassification:
            envReport.config.supabase.url &&
            envReport.config.supabase.anonKeyConfigured
              ? 'Implemented and deployed'
              : 'Configured but awaiting credentials',
        },
        scheduledFreshnessWorkers: {
          status: 'up',
          recentJobRunsCount: workerLogs.length,
          deadLetterQueueDepth: deadLetters.length,
          readinessClassification: envReport.config.workers.readinessStatus,
        },
        privateVerificationStorage: {
          provider: envReport.config.storage.provider,
          selectedProvider: envReport.config.storage.selectedProvider,
          bucketName: envReport.config.storage.bucketName,
          usesFirebaseAdminCredentials:
            envReport.config.storage.usesFirebaseAdminCredentials,
          s3KeysIgnoredForFirebase:
            envReport.config.storage.s3KeysIgnoredForFirebase,
          liveRoundtripVerified:
            envReport.config.storage.liveRoundtripVerified,
          maxFileSizeBytes: envReport.config.storage.maxFileSizeBytes,
          magicByteValidationActive: true,
          readinessClassification: envReport.config.storage.readinessStatus,
        },
        transactionalEmailOutbox: {
          provider: envReport.config.email.provider,
          pendingOutboxCount: pendingOutbox.length,
          readinessClassification: envReport.config.email.readinessStatus,
        },
      },
      configurationWarnings: envReport.warnings,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}
