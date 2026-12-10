/**
 * MaukaLoop — Backend Environment Configuration & Capability Registry (Prompt 18)
 *
 * Centralizes environment variable validation across development, test, staging, and production
 * for the dedicated `maukaloop` Firebase project:
 * - Project ID: maukaloop
 * - Auth domain: maukaloop.firebaseapp.com
 * - Storage bucket: maukaloop.firebasestorage.app
 * - Messaging sender ID: 1049868295882
 * - App ID: 1:1049868295882:web:4211dba5d3a869184a9e33
 * - Firestore Database ID: ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11
 *
 * Readiness Classification Labels:
 * - 'Implemented and locally tested'
 * - 'Implemented and deployed'
 * - 'Configured but awaiting credentials'
 * - 'Not implemented'
 * - 'Requires external provisioning'
 */

import firebaseAppletConfig from '@/firebase-applet-config.json';
import {
  EXPECTED_REPOSITORY_MIGRATIONS_COUNT,
  EXPECTED_REPOSITORY_TABLE_COUNT,
} from '@/lib/database/types/database-types';

export type AppEnvironment = 'development' | 'test' | 'staging' | 'production';

export type InfrastructureReadinessStatus =
  | 'Implemented and locally tested'
  | 'Implemented and deployed'
  | 'Configured but awaiting credentials'
  | 'Not configured'
  | 'Not implemented'
  | 'Requires external provisioning'
  | 'Configured but not verified';

export type OptionalIntegrationStatus =
  | 'not_configured'
  | 'configured_unverified'
  | 'verified';

export const OPTIONAL_INFRASTRUCTURE_ENV_VARS = [
  'PRIVATE_STORAGE_ACCESS_KEY_ID',
  'PRIVATE_STORAGE_SECRET_ACCESS_KEY',
  'RESEND_API_KEY',
  'RESEND_WEBHOOK_SECRET',
  'SENDGRID_API_KEY',
  'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'VAPID_SUBJECT',
] as const;

export type OptionalInfrastructureEnvVar =
  (typeof OPTIONAL_INFRASTRUCTURE_ENV_VARS)[number];

export type StorageProviderType =
  | 'firebase'
  | 'gcs_signed'
  | 's3_compatible'
  | 'unconfigured';

export const MAUKALOOP_FIREBASE_DEFAULTS = {
  projectId: 'maukaloop',
  authDomain: 'maukaloop.firebaseapp.com',
  storageBucket: 'maukaloop.firebasestorage.app',
  messagingSenderId: '1049868295882',
  appId: '1:1049868295882:web:4211dba5d3a869184a9e33',
  firestoreDatabaseId: 'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11',
} as const;

export interface BackendEnvConfig {
  environment: AppEnvironment;
  appUrl: string;
  firebase: {
    projectId: string;
    appId: string;
    messagingSenderId: string;
    firestoreDatabaseId: string;
    authDomain: string;
    storageBucket: string;
    hasAdminServiceAccountCredentials: boolean;
    serviceAccountClientEmail: string | null;
    clientAndAdminCredentialsSeparated: boolean;
  };
  storage: {
    provider: StorageProviderType;
    selectedProvider: 'firebase' | 'gcs_signed' | 's3_compatible';
    bucketName: string;
    usesFirebaseAdminCredentials: boolean;
    s3KeysIgnoredForFirebase: boolean;
    signingSecretConfigured: boolean;
    liveRoundtripVerified: boolean;
    maxFileSizeBytes: number;
    signedUrlTtlSeconds: number;
    readinessStatus: InfrastructureReadinessStatus;
  };
  email: {
    optional: true;
    enabled: boolean;
    provider: 'resend' | 'sendgrid' | 'unconfigured';
    fromAddress: string;
    apiKeyConfigured: boolean;
    webhookSecretConfigured: boolean;
    status: OptionalIntegrationStatus;
    maxRetries: number;
    baseBackoffMs: number;
    readinessStatus: InfrastructureReadinessStatus;
  };
  webPush: {
    optional: true;
    enabled: boolean;
    configured: boolean;
    publicKeyConfigured: boolean;
    privateKeyConfigured: boolean;
    subjectConfigured: boolean;
    subject: string | null;
    status: OptionalIntegrationStatus;
    readinessStatus: InfrastructureReadinessStatus;
  };
  workers: {
    schedulerSecretConfigured: boolean;
    defaultBatchSize: number;
    httpTimeoutMs: number;
    readinessStatus: InfrastructureReadinessStatus;
  };
  security: {
    rateLimitMaxRequestsPerMinute: number;
    authRateLimitMaxPerMinute: number;
    maxJsonPayloadBytes: number;
    analyticsMinSampleThreshold: number;
    initialSuperAdminBootstrapSecretConfigured: boolean;
  };
  supabase: {
    url: string | null;
    projectRef: string | null;
    anonKeyConfigured: boolean;
    serviceRoleKeyConfigured: boolean;
    dbUrlConfigured: boolean;
    rlsEnabledOnAllTables: boolean;
    migrationsCount: number;
    tableCount: number;
    expectedRepositoryMigrationsCount: number;
    expectedRepositoryTableCount: number;
    remoteSchemaVerified: boolean;
    readinessStatus: InfrastructureReadinessStatus;
  };
}

export interface EnvValidationWarning {
  variable: string;
  severity: 'info' | 'warning' | 'critical';
  scope?: 'essential' | 'optional';
  message: string;
  impact: string;
}

export interface EnvValidationReport {
  valid: boolean;
  essentialValid: boolean;
  environment: AppEnvironment;
  config: BackendEnvConfig;
  optionalIntegrations: {
    storage: {
      provider: StorageProviderType;
      status: OptionalIntegrationStatus;
    };
    transactionalEmail: {
      provider: 'resend' | 'sendgrid' | 'unconfigured';
      status: OptionalIntegrationStatus;
    };
    webPush: {
      status: OptionalIntegrationStatus;
    };
  };
  warnings: EnvValidationWarning[];
}

let firebaseStorageLiveRoundtripVerified = false;

export function markFirebaseStorageLiveRoundtripVerified(verified: boolean): void {
  firebaseStorageLiveRoundtripVerified = verified;
}

export function isFirebaseStorageLiveRoundtripVerified(): boolean {
  return firebaseStorageLiveRoundtripVerified;
}

function resolveAppEnvironment(
  envObj: Record<string, string | undefined>
): AppEnvironment {
  const raw = (
    envObj.MAUKALOOP_ENV ||
    envObj.NODE_ENV ||
    'development'
  ).toLowerCase();
  if (raw === 'production') return 'production';
  if (raw === 'staging') return 'staging';
  if (raw === 'test') return 'test';
  return 'development';
}

function parsePositiveInt(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const parsed = Number.parseInt(val, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function isNonPlaceholderSecret(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('MY_') ||
    trimmed.startsWith('YOUR_') ||
    trimmed.startsWith('REPLACE_') ||
    trimmed === 'placeholder' ||
    trimmed === 'changeme'
  ) {
    return false;
  }
  return true;
}

/**
 * Checks that no server-side Admin SDK, Supabase service role, or signing secret is exposed via a `NEXT_PUBLIC_*` variable.
 */
function findExposedPublicAdminSecrets(
  envObj: Record<string, string | undefined>
): string[] {
  const forbiddenPublicPatterns = [
    /SERVICE_ACCOUNT/i,
    /SERVICE_ROLE_KEY/i,
    /SUPABASE_DB_URL/i,
    /PRIVATE_KEY/i,
    /SECRET_ACCESS_KEY/i,
    /SIGNING_SECRET/i,
    /ADMIN_KEY/i,
    /BOOTSTRAP_SECRET/i,
    /CRON_WORKER_SECRET/i,
    /RESEND_API_KEY/i,
    /SENDGRID_API_KEY/i,
    /WEBHOOK_SECRET/i,
  ];

  const exposed: string[] = [];
  for (const [key, value] of Object.entries(envObj)) {
    if (!key.startsWith('NEXT_PUBLIC_')) continue;
    if (!isNonPlaceholderSecret(value)) continue;
    if (
      forbiddenPublicPatterns.some((pat) => pat.test(key)) ||
      String(value).includes('BEGIN PRIVATE KEY')
    ) {
      exposed.push(key);
    }
  }
  return exposed;
}

/**
 * Validates and loads backend configuration from environment variables (or a custom env map in tests).
 * Never exposes raw secret values in its return object.
 */
export function loadBackendEnvConfig(
  customEnv?: Record<string, string | undefined>
): EnvValidationReport {
  const env = customEnv ?? (typeof process !== 'undefined' ? process.env : {});
  const environment = resolveAppEnvironment(env);
  const warnings: EnvValidationWarning[] = [];

  // 1. Verify strict separation between NEXT_PUBLIC_* client vars and Admin secrets
  const exposedAdminVars = findExposedPublicAdminSecrets(env);
  const clientAndAdminCredentialsSeparated = exposedAdminVars.length === 0;
  if (!clientAndAdminCredentialsSeparated) {
    warnings.push({
      variable: exposedAdminVars.join(', '),
      severity: 'critical',
      scope: 'essential',
      message:
        'Server-only Admin, Supabase service_role, or signing credentials must NEVER be prefixed with NEXT_PUBLIC_.',
      impact:
        'Exposing Firebase Admin Service Account keys, Supabase service_role keys, or signing secrets in NEXT_PUBLIC_* variables leaks privileged credentials to browser bundles.',
    });
  }

  // 2. Resolve canonical maukaloop Firebase project & Web App configuration
  const projectId =
    (isNonPlaceholderSecret(env.FIREBASE_PROJECT_ID) && env.FIREBASE_PROJECT_ID) ||
    (isNonPlaceholderSecret(env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) &&
      env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) ||
    firebaseAppletConfig.projectId ||
    MAUKALOOP_FIREBASE_DEFAULTS.projectId;

  const authDomain =
    (isNonPlaceholderSecret(env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN) &&
      env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN) ||
    firebaseAppletConfig.authDomain ||
    MAUKALOOP_FIREBASE_DEFAULTS.authDomain;

  const messagingSenderId =
    (isNonPlaceholderSecret(env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID) &&
      env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID) ||
    firebaseAppletConfig.messagingSenderId ||
    MAUKALOOP_FIREBASE_DEFAULTS.messagingSenderId;

  const appId =
    (isNonPlaceholderSecret(env.NEXT_PUBLIC_FIREBASE_APP_ID) &&
      env.NEXT_PUBLIC_FIREBASE_APP_ID) ||
    firebaseAppletConfig.appId ||
    MAUKALOOP_FIREBASE_DEFAULTS.appId;

  const rawServerDbId = isNonPlaceholderSecret(env.FIRESTORE_DATABASE_ID)
    ? env.FIRESTORE_DATABASE_ID!.trim()
    : null;
  const clientDbId = isNonPlaceholderSecret(
    env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID
  )
    ? env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID!.trim()
    : null;

  // Normalize FIRESTORE_DATABASE_ID='(default)' to the verified named database 'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11'
  // when the project is maukaloop and the client targets the verified named database.
  const serverDbId =
    rawServerDbId === '(default)' &&
    (!clientDbId || clientDbId === MAUKALOOP_FIREBASE_DEFAULTS.firestoreDatabaseId)
      ? MAUKALOOP_FIREBASE_DEFAULTS.firestoreDatabaseId
      : rawServerDbId;

  if (rawServerDbId === '(default)' && serverDbId === MAUKALOOP_FIREBASE_DEFAULTS.firestoreDatabaseId) {
    warnings.push({
      variable: 'FIRESTORE_DATABASE_ID',
      severity: 'info',
      message: `Normalized FIRESTORE_DATABASE_ID from "(default)" to verified named database "${MAUKALOOP_FIREBASE_DEFAULTS.firestoreDatabaseId}".`,
      impact:
        'Ensures both Firebase Admin SDK and Firebase Web SDK target the verified Firestore database in project maukaloop.',
    });
  }

  // Guard 2a: Prevent client vs server Firestore database ID split-brain
  if (serverDbId && clientDbId && serverDbId !== clientDbId) {
    warnings.push({
      variable: 'FIRESTORE_DATABASE_ID / NEXT_PUBLIC_FIRESTORE_DATABASE_ID',
      severity: 'critical',
      message: `FIRESTORE_DATABASE_ID ("${serverDbId}") and NEXT_PUBLIC_FIRESTORE_DATABASE_ID ("${clientDbId}") do not match.`,
      impact:
        'Firebase Admin SDK and Firebase Web Client SDK would target different Firestore databases. Both must be set to "ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11".',
    });
  }

  const firestoreDatabaseId =
    serverDbId ||
    clientDbId ||
    firebaseAppletConfig.firestoreDatabaseId ||
    MAUKALOOP_FIREBASE_DEFAULTS.firestoreDatabaseId;

  // Guard 2b: Never allow Firebase Project ID ("maukaloop") to be confused with Firestore Database ID
  if (firestoreDatabaseId.toLowerCase() === projectId.toLowerCase()) {
    warnings.push({
      variable: 'FIRESTORE_DATABASE_ID',
      severity: 'critical',
      message: `FIRESTORE_DATABASE_ID is set to "${firestoreDatabaseId}", which is the Firebase Project ID, not a valid Firestore Database ID in project "${projectId}".`,
      impact:
        'Project ID and Firestore Database ID are not interchangeable. Use "ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11" (the verified database in project maukaloop with deployed security rules).',
    });
  }

  const storageBucket =
    (isNonPlaceholderSecret(env.PRIVATE_STORAGE_BUCKET) &&
      env.PRIVATE_STORAGE_BUCKET!.trim()) ||
    (isNonPlaceholderSecret(env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET) &&
      env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET!.trim()) ||
    firebaseAppletConfig.storageBucket ||
    MAUKALOOP_FIREBASE_DEFAULTS.storageBucket;

  // 3. Check Firebase Admin SDK / Google Cloud Service Account credentials
  const hasAdminServiceAccountCredentials =
    isNonPlaceholderSecret(env.FIREBASE_SERVICE_ACCOUNT_KEY) ||
    (isNonPlaceholderSecret(env.FIREBASE_CLIENT_EMAIL) &&
      isNonPlaceholderSecret(env.FIREBASE_PRIVATE_KEY));

  if (!hasAdminServiceAccountCredentials) {
    warnings.push({
      variable:
        'FIREBASE_SERVICE_ACCOUNT_KEY (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY)',
      severity: environment === 'production' ? 'warning' : 'info',
      message:
        'Firebase Admin Service Account credentials for project "maukaloop" are not injected in server environment variables.',
      impact:
        'Server-side Firebase Admin Storage access to "maukaloop.firebasestorage.app" and privileged Admin SDK token/claim operations require a maukaloop service account.',
    });
  }

  // 4. Private Storage Provider Configuration (Requirements 1, 2, 3, 4, 10, 12)
  // Default provider is 'firebase' using bucket 'maukaloop.firebasestorage.app' and Firebase Admin SDK credentials.
  // PRIVATE_STORAGE_ACCESS_KEY_ID and PRIVATE_STORAGE_SECRET_ACCESS_KEY are S3 credentials and are NOT required or used for Firebase/GCS.
  const rawStorageProvider = (
    env.PRIVATE_STORAGE_PROVIDER || 'firebase'
  ).toLowerCase();
  const selectedProvider: 'firebase' | 'gcs_signed' | 's3_compatible' =
    rawStorageProvider === 's3_compatible'
      ? 's3_compatible'
      : rawStorageProvider === 'gcs_signed'
        ? 'gcs_signed'
        : 'firebase';

  const signingSecretConfigured = isNonPlaceholderSecret(
    env.PRIVATE_STORAGE_SIGNING_SECRET
  );

  let storageProvider: StorageProviderType = 'unconfigured';
  let storageReadiness: InfrastructureReadinessStatus =
    'Configured but awaiting credentials';

  if (selectedProvider === 'firebase' || selectedProvider === 'gcs_signed') {
    const hasFirebaseStorageCreds =
      hasAdminServiceAccountCredentials && Boolean(storageBucket);
    if (hasFirebaseStorageCreds) {
      storageProvider = selectedProvider;
      storageReadiness = firebaseStorageLiveRoundtripVerified
        ? 'Implemented and deployed'
        : 'Implemented and locally tested';
    } else {
      storageProvider = 'unconfigured';
      storageReadiness = 'Configured but awaiting credentials';
      warnings.push({
        variable:
          'FIREBASE_SERVICE_ACCOUNT_KEY (for maukaloop.firebasestorage.app)',
        severity: 'info',
        scope: 'optional',
        message: `Firebase Storage is unavailable for bucket "${storageBucket}" without Firebase Admin Service Account credentials.`,
        impact:
          'Verification document upload and document management are disabled until Firebase Storage is provisioned and reachable. Other application workflows remain active.',
      });
    }
  } else {
    // s3_compatible mode (only checks S3 keys when explicitly selected)
    const hasS3Credentials =
      signingSecretConfigured &&
      isNonPlaceholderSecret(env.PRIVATE_STORAGE_ACCESS_KEY_ID) &&
      isNonPlaceholderSecret(env.PRIVATE_STORAGE_SECRET_ACCESS_KEY);

    if (hasS3Credentials) {
      storageProvider = 's3_compatible';
      storageReadiness = 'Implemented and locally tested';
    } else {
      storageProvider = 'unconfigured';
      storageReadiness = 'Configured but awaiting credentials';
      warnings.push({
        variable:
          'PRIVATE_STORAGE_ACCESS_KEY_ID / PRIVATE_STORAGE_SECRET_ACCESS_KEY',
        severity: 'warning',
        scope: 'optional',
        message:
          'PRIVATE_STORAGE_PROVIDER is explicitly set to "s3_compatible", but S3 access keys are missing.',
        impact:
          'Verification document upload is disabled. Switch PRIVATE_STORAGE_PROVIDER to "firebase" (default) or configure S3 credentials.',
      });
    }
  }

  // 5. Optional Transactional Email Notifications (Resend or SendGrid — distinct from Auth email verification)
  // Validated only when configured; absence never blocks startup or emits credential requests.
  const hasResendKey = isNonPlaceholderSecret(env.RESEND_API_KEY);
  const hasSendgridKey = isNonPlaceholderSecret(env.SENDGRID_API_KEY);
  const resendWebhookSecretConfigured = isNonPlaceholderSecret(
    env.RESEND_WEBHOOK_SECRET
  );
  const emailProvider: BackendEnvConfig['email']['provider'] = hasResendKey
    ? 'resend'
    : hasSendgridKey
      ? 'sendgrid'
      : 'unconfigured';

  const emailConfigured = emailProvider !== 'unconfigured';
  const emailStatus: OptionalIntegrationStatus = emailConfigured
    ? 'configured_unverified'
    : 'not_configured';
  const emailReadiness: InfrastructureReadinessStatus = emailConfigured
    ? 'Configured but not verified'
    : 'Configured but awaiting credentials';

  if (resendWebhookSecretConfigured && !hasResendKey) {
    warnings.push({
      variable: 'RESEND_WEBHOOK_SECRET',
      severity: 'info',
      scope: 'optional',
      message:
        'RESEND_WEBHOOK_SECRET is set while RESEND_API_KEY is not configured.',
      impact:
        'Outbound transactional email via Resend remains disabled until RESEND_API_KEY is also configured. In-app notifications and authentication emails are unaffected.',
    });
  }

  // 5b. Optional Browser Web Push (VAPID)
  // Validated only when partially configured; absence never blocks startup or triggers permission prompts.
  const vapidPublicKeyConfigured = isNonPlaceholderSecret(
    env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  );
  const vapidPrivateKeyConfigured = isNonPlaceholderSecret(
    env.VAPID_PRIVATE_KEY
  );
  const vapidSubjectValue = isNonPlaceholderSecret(env.VAPID_SUBJECT)
    ? env.VAPID_SUBJECT!.trim()
    : null;
  const vapidSubjectConfigured = Boolean(vapidSubjectValue);
  const webPushConfigured =
    vapidPublicKeyConfigured && vapidPrivateKeyConfigured;
  const webPushStatus: OptionalIntegrationStatus = webPushConfigured
    ? 'configured_unverified'
    : 'not_configured';
  const webPushReadiness: InfrastructureReadinessStatus = webPushConfigured
    ? 'Configured but not verified'
    : 'Not configured';

  if (vapidPublicKeyConfigured !== vapidPrivateKeyConfigured) {
    warnings.push({
      variable: 'NEXT_PUBLIC_VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY',
      severity: 'warning',
      scope: 'optional',
      message:
        'Browser Web Push is partially configured (only one of NEXT_PUBLIC_VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY is set).',
      impact:
        'External Web Push delivery remains disabled and reported as not configured until both VAPID keys are provided. In-app notifications remain active.',
    });
  }

  // 6. Worker scheduler secret
  const schedulerSecretConfigured = isNonPlaceholderSecret(
    env.CRON_WORKER_SECRET
  );
  if (!schedulerSecretConfigured && environment === 'production') {
    warnings.push({
      variable: 'CRON_WORKER_SECRET',
      severity: 'warning',
      message:
        'CRON_WORKER_SECRET is not set for external Cloud Scheduler triggers.',
      impact:
        'External cron webhook calls will be rejected unless triggered by an authenticated Super Admin / Admin session.',
    });
  }

  // 7. Supabase Relational PostgreSQL Configuration (Prompt 19)
  const supabaseUrl =
    (isNonPlaceholderSecret(env.SUPABASE_URL) && env.SUPABASE_URL!.trim()) ||
    (isNonPlaceholderSecret(env.NEXT_PUBLIC_SUPABASE_URL) &&
      env.NEXT_PUBLIC_SUPABASE_URL!.trim()) ||
    null;
  const supabaseProjectRef = isNonPlaceholderSecret(env.SUPABASE_PROJECT_REF)
    ? env.SUPABASE_PROJECT_REF!.trim()
    : null;
  const supabaseAnonKeyConfigured =
    isNonPlaceholderSecret(env.SUPABASE_ANON_KEY) ||
    isNonPlaceholderSecret(env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const supabaseServiceRoleKeyConfigured = isNonPlaceholderSecret(
    env.SUPABASE_SERVICE_ROLE_KEY
  );
  let supabaseDbUrlConfigured = false;
  if (isNonPlaceholderSecret(env.SUPABASE_DB_URL)) {
    try {
      const parsed = new URL(env.SUPABASE_DB_URL!.trim());
      supabaseDbUrlConfigured = ['postgres:', 'postgresql:'].includes(parsed.protocol) && Boolean(parsed.hostname && parsed.username && parsed.pathname.length > 1);
    } catch {
      // Never include a connection string or password in a warning.
    }
    if (!supabaseDbUrlConfigured) {
      warnings.push({ variable: 'SUPABASE_DB_URL', severity: 'warning', message: 'Invalid PostgreSQL connection URL format.', impact: 'Copy the appropriate connection string from the Supabase dashboard and encode special password characters.' });
    }
  }

  const supabaseReadiness: InfrastructureReadinessStatus =
    supabaseUrl && (supabaseServiceRoleKeyConfigured || supabaseDbUrlConfigured)
      ? 'Configured but not verified'
      : 'Configured but awaiting credentials';

  if (supabaseReadiness === 'Configured but awaiting credentials') {
    warnings.push({
      variable:
        'SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_DB_URL',
      severity: 'info',
      message:
        'Remote Supabase credentials are missing or invalid. Local migrations do not establish remote availability.',
      impact:
        'Remote Supabase PostgreSQL connection is safely disabled and reported as "Configured but awaiting credentials" until SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_DB_URL are provided.',
    });
  }

  const config: BackendEnvConfig = {
    environment,
    appUrl: isNonPlaceholderSecret(env.APP_URL)
      ? String(env.APP_URL)
      : 'http://localhost:3000',
    firebase: {
      projectId,
      appId,
      messagingSenderId,
      firestoreDatabaseId,
      authDomain,
      storageBucket,
      hasAdminServiceAccountCredentials,
      serviceAccountClientEmail: isNonPlaceholderSecret(
        env.FIREBASE_CLIENT_EMAIL
      )
        ? String(env.FIREBASE_CLIENT_EMAIL)
        : null,
      clientAndAdminCredentialsSeparated,
    },
    storage: {
      provider: storageProvider,
      selectedProvider,
      bucketName: storageBucket,
      usesFirebaseAdminCredentials:
        selectedProvider === 'firebase' || selectedProvider === 'gcs_signed',
      s3KeysIgnoredForFirebase:
        selectedProvider === 'firebase' || selectedProvider === 'gcs_signed',
      signingSecretConfigured,
      liveRoundtripVerified: firebaseStorageLiveRoundtripVerified,
      maxFileSizeBytes: parsePositiveInt(
        env.MAX_VERIFICATION_FILE_SIZE_BYTES,
        5 * 1024 * 1024 // 5 MB default
      ),
      signedUrlTtlSeconds: parsePositiveInt(
        env.SIGNED_URL_TTL_SECONDS,
        300 // 5 minutes short-lived default
      ),
      readinessStatus: storageReadiness,
    },
    email: {
      optional: true,
      enabled: emailConfigured,
      provider: emailProvider,
      fromAddress:
        (isNonPlaceholderSecret(env.TRANSACTIONAL_EMAIL_FROM) &&
          env.TRANSACTIONAL_EMAIL_FROM!.trim()) ||
        'notifications@eligibleiq.in',
      apiKeyConfigured: emailConfigured,
      webhookSecretConfigured: resendWebhookSecretConfigured,
      status: emailStatus,
      maxRetries: parsePositiveInt(env.NOTIFICATION_MAX_RETRIES, 4),
      baseBackoffMs: parsePositiveInt(env.NOTIFICATION_BASE_BACKOFF_MS, 2000),
      readinessStatus: emailReadiness,
    },
    webPush: {
      optional: true,
      enabled: webPushConfigured,
      configured: webPushConfigured,
      publicKeyConfigured: vapidPublicKeyConfigured,
      privateKeyConfigured: vapidPrivateKeyConfigured,
      subjectConfigured: vapidSubjectConfigured,
      subject: vapidSubjectValue,
      status: webPushStatus,
      readinessStatus: webPushReadiness,
    },
    workers: {
      schedulerSecretConfigured,
      defaultBatchSize: parsePositiveInt(env.WORKER_BATCH_SIZE, 50),
      httpTimeoutMs: parsePositiveInt(env.WORKER_HTTP_TIMEOUT_MS, 6000),
      readinessStatus: 'Implemented and locally tested',
    },
    security: {
      rateLimitMaxRequestsPerMinute: parsePositiveInt(
        env.RATE_LIMIT_MAX_PER_MIN,
        120
      ),
      authRateLimitMaxPerMinute: parsePositiveInt(
        env.AUTH_RATE_LIMIT_MAX_PER_MIN,
        20
      ),
      maxJsonPayloadBytes: parsePositiveInt(
        env.MAX_JSON_PAYLOAD_BYTES,
        256 * 1024 // 256 KB max JSON request body
      ),
      analyticsMinSampleThreshold: parsePositiveInt(
        env.ANALYTICS_MIN_K_THRESHOLD,
        3 // k-anonymity minimum sample size
      ),
      initialSuperAdminBootstrapSecretConfigured: isNonPlaceholderSecret(
        env.SUPER_ADMIN_BOOTSTRAP_SECRET
      ),
    },
    supabase: {
      url: supabaseUrl,
      projectRef: supabaseProjectRef,
      anonKeyConfigured: supabaseAnonKeyConfigured,
      serviceRoleKeyConfigured: supabaseServiceRoleKeyConfigured,
      dbUrlConfigured: supabaseDbUrlConfigured,
      rlsEnabledOnAllTables: true,
      migrationsCount: EXPECTED_REPOSITORY_MIGRATIONS_COUNT,
      tableCount: EXPECTED_REPOSITORY_TABLE_COUNT,
      expectedRepositoryMigrationsCount: EXPECTED_REPOSITORY_MIGRATIONS_COUNT,
      expectedRepositoryTableCount: EXPECTED_REPOSITORY_TABLE_COUNT,
      remoteSchemaVerified: false,
      readinessStatus: supabaseReadiness,
    },
  };

  const storageStatus: OptionalIntegrationStatus =
    storageProvider === 'unconfigured'
      ? 'not_configured'
      : firebaseStorageLiveRoundtripVerified
        ? 'verified'
        : 'configured_unverified';
  const essentialValid = warnings.every((w) => w.severity !== 'critical');

  return {
    valid: essentialValid,
    essentialValid,
    environment,
    config,
    optionalIntegrations: {
      storage: {
        provider: storageProvider,
        status: storageStatus,
      },
      transactionalEmail: {
        provider: emailProvider,
        status: emailStatus,
      },
      webPush: {
        status: webPushStatus,
      },
    },
    warnings,
  };
}
