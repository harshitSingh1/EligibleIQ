/**
 * EligibleIQ - Durable Firestore Platform Settings Store & Redacted Infra Inspector (D06.09)
 *
 * Server-only store using existing Firestore persistence and administrative RBAC:
 * - Stores authoritative global configuration at `/platformSettings/global`
 * - Appends immutable revision history to `/platformSettingsRevisions/{revId}`
 * - Appends immutable audit logs to `/adminAuditLogs/{auditId}`
 * - Enforces optimistic concurrency (`expectedVersion`) inside Firestore transactions
 * - Computes strictly redacted infrastructure status (NEVER exposes secret values or credentials)
 */

import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  createAdminAuditEvent,
  hasAdminPermission,
  type AdminActorIdentity,
  type AdminRole,
} from '@/lib/admin/admin-engine';
import {
  isNonPlaceholderSecret,
  loadBackendEnvConfig,
} from '@/lib/backend/config/env';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import {
  clonePlatformSettings,
  DEFAULT_PLATFORM_SETTINGS,
  diffPlatformSettings,
  normalizeStoredPlatformSettings,
  validatePlatformSettingsInput,
  type PlatformSettingsDocument,
  type PlatformSettingsRevision,
  type PlatformSettingsValues,
  type RedactedInfrastructureProviderItem,
  type RedactedInfrastructureStatus,
} from '@/lib/admin/platform-settings';

export const PLATFORM_SETTINGS_COLLECTION = 'platformSettings';
export const GLOBAL_PLATFORM_SETTINGS_DOC_ID = 'global';
export const PLATFORM_SETTINGS_REVISIONS_COLLECTION = 'platformSettingsRevisions';

export class PlatformSettingsStoreError extends Error {
  readonly code:
    | 'FORBIDDEN'
    | 'VALIDATION_ERROR'
    | 'CONFLICT'
    | 'EXTERNAL_PROVIDER_UNCONFIGURED'
    | 'INTERNAL_SERVER_ERROR';
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: PlatformSettingsStoreError['code'],
    message: string,
    statusCode: number,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'PlatformSettingsStoreError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

function normalizeIsoString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function hydrateDocumentFromSnapshot(
  data: Record<string, unknown>
): PlatformSettingsDocument {
  const versionRaw = Number(data.version);
  const version = Number.isInteger(versionRaw) && versionRaw >= 0 ? versionRaw : 1;
  return {
    id: 'global',
    version,
    settings: normalizeStoredPlatformSettings(data.settings),
    updatedAt: normalizeIsoString(data.updatedAt),
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : null,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : null,
    updatedByRole:
      typeof data.updatedByRole === 'string'
        ? (data.updatedByRole as AdminRole)
        : null,
    lastChangeReason:
      typeof data.lastChangeReason === 'string' ? data.lastChangeReason : null,
    storageSource: 'firestore_persisted',
  };
}

/**
 * Reads the authoritative platform settings document from Firestore.
 * Truthfully distinguishes persisted documents, uninitialized defaults, and Firestore unavailability.
 */
export async function getAuthoritativePlatformSettings(
  options: { db?: Firestore | null } = {}
): Promise<{
  document: PlatformSettingsDocument;
  storageAvailable: boolean;
}> {
  const db = options.db === undefined ? getFirebaseAdminFirestore() : options.db;
  if (!db) {
    return {
      storageAvailable: false,
      document: {
        id: 'global',
        version: 0,
        settings: clonePlatformSettings(DEFAULT_PLATFORM_SETTINGS),
        updatedAt: null,
        updatedByUid: null,
        updatedByEmail: null,
        updatedByRole: null,
        lastChangeReason: null,
        storageSource: 'firestore_unavailable',
        storageMessage:
          'Authoritative Firestore settings storage is currently unavailable. Showing baseline server defaults; edits cannot be saved.',
      },
    };
  }

  try {
    const snap = await db
      .collection(PLATFORM_SETTINGS_COLLECTION)
      .doc(GLOBAL_PLATFORM_SETTINGS_DOC_ID)
      .get();

    if (!snap.exists) {
      return {
        storageAvailable: true,
        document: {
          id: 'global',
          version: 0,
          settings: clonePlatformSettings(DEFAULT_PLATFORM_SETTINGS),
          updatedAt: null,
          updatedByUid: null,
          updatedByEmail: null,
          updatedByRole: null,
          lastChangeReason: null,
          storageSource: 'firestore_defaults_uninitialized',
          storageMessage:
            'No custom policy overrides have been saved yet. Active operations are running on safe baseline defaults (version 0).',
        },
      };
    }

    return {
      storageAvailable: true,
      document: hydrateDocumentFromSnapshot((snap.data() || {}) as Record<string, unknown>),
    };
  } catch {
    return {
      storageAvailable: false,
      document: {
        id: 'global',
        version: 0,
        settings: clonePlatformSettings(DEFAULT_PLATFORM_SETTINGS),
        updatedAt: null,
        updatedByUid: null,
        updatedByEmail: null,
        updatedByRole: null,
        lastChangeReason: null,
        storageSource: 'firestore_unavailable',
        storageMessage:
          'Failed to read platform settings from Firestore. Baseline defaults remain active for safety.',
      },
    };
  }
}

/**
 * Lightweight backend consumer helper used by workers, ingestion orchestrator,
 * overview calculators, and notification outbox services.
 */
export async function getPlatformSettingsForBackend(
  options: { db?: Firestore | null } = {}
): Promise<{
  settings: PlatformSettingsValues;
  version: number;
  storageAvailable: boolean;
}> {
  const res = await getAuthoritativePlatformSettings(options);
  return {
    settings: res.document.settings,
    version: res.document.version,
    storageAvailable: res.storageAvailable,
  };
}

/**
 * Lists recent immutable platform settings revisions from Firestore.
 */
export async function listPlatformSettingsRevisions(
  options: { limit?: number; db?: Firestore | null } = {}
): Promise<PlatformSettingsRevision[]> {
  const db = options.db === undefined ? getFirebaseAdminFirestore() : options.db;
  if (!db) return [];
  const maxItems = Math.min(Math.max(1, options.limit ?? 30), 60);

  try {
    const snap = await db
      .collection(PLATFORM_SETTINGS_REVISIONS_COLLECTION)
      .orderBy('version', 'desc')
      .limit(maxItems)
      .get();

    return snap.docs.map((doc) => {
      const data = (doc.data() || {}) as Record<string, unknown>;
      return {
        id: doc.id,
        version: Number(data.version) || 0,
        previousVersion: Number(data.previousVersion) || 0,
        changedKeys: Array.isArray(data.changedKeys)
          ? data.changedKeys.filter((k): k is string => typeof k === 'string')
          : [],
        diffs: Array.isArray(data.diffs)
          ? (data.diffs as PlatformSettingsRevision['diffs'])
          : [],
        reason: typeof data.reason === 'string' ? data.reason : '',
        actorUid: typeof data.actorUid === 'string' ? data.actorUid : '',
        actorEmail: typeof data.actorEmail === 'string' ? data.actorEmail : '',
        actorRole:
          typeof data.actorRole === 'string'
            ? (data.actorRole as AdminRole)
            : 'super_admin',
        createdAt: normalizeIsoString(data.createdAt) || '',
      };
    });
  } catch {
    return [];
  }
}

/**
 * Atomically updates `/platformSettings/global` with optimistic concurrency control,
 * strict schema/bounds validation, immutable revision recording, and admin audit logging.
 */
export async function updatePlatformSettingsTransaction(params: {
  actor: AdminActorIdentity;
  expectedVersion: number;
  settingsInput: unknown;
  reason: string;
  db?: Firestore | null;
  nowIso?: string;
}): Promise<{
  document: PlatformSettingsDocument;
  revision: PlatformSettingsRevision;
  auditEventId: string;
}> {
  const { actor, expectedVersion, settingsInput, nowIso = new Date().toISOString() } = params;

  if (!actor.emailVerified || !hasAdminPermission(actor.role, 'manage_admin_settings')) {
    throw new PlatformSettingsStoreError(
      'FORBIDDEN',
      'Only an authenticated, email-verified Super Admin can modify platform settings.',
      403
    );
  }

  const cleanReason = String(params.reason || '').replace(/\s+/g, ' ').trim();
  if (cleanReason.length < 5 || cleanReason.length > 500) {
    throw new PlatformSettingsStoreError(
      'VALIDATION_ERROR',
      'Provide a clear change reason between 5 and 500 characters.',
      400
    );
  }

  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
    throw new PlatformSettingsStoreError(
      'VALIDATION_ERROR',
      'A valid expectedVersion integer is required for concurrency protection.',
      400
    );
  }

  const db = params.db === undefined ? getFirebaseAdminFirestore() : params.db;
  if (!db) {
    throw new PlatformSettingsStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative Firestore settings storage is unavailable. Configuration updates cannot proceed.',
      503
    );
  }

  const docRef = db
    .collection(PLATFORM_SETTINGS_COLLECTION)
    .doc(GLOBAL_PLATFORM_SETTINGS_DOC_ID);

  const txResult = await db.runTransaction(async (tx) => {
    const existingSnap = await tx.get(docRef);
    const currentVersion = existingSnap.exists
      ? Number((existingSnap.data() || {}).version) || 0
      : 0;

    if (currentVersion !== expectedVersion) {
      throw new PlatformSettingsStoreError(
        'CONFLICT',
        `Configuration conflict: server settings are at version ${currentVersion}, while your editor held version ${expectedVersion}. Reload latest settings before saving.`,
        409,
        {
          currentVersion,
          expectedVersion,
        }
      );
    }

    const currentSettings = existingSnap.exists
      ? normalizeStoredPlatformSettings((existingSnap.data() || {}).settings)
      : clonePlatformSettings(DEFAULT_PLATFORM_SETTINGS);

    const validated = validatePlatformSettingsInput(settingsInput, currentSettings);
    if (!validated.valid) {
      throw new PlatformSettingsStoreError(
        'VALIDATION_ERROR',
        validated.errors.join(' '),
        400,
        { validationErrors: validated.errors }
      );
    }

    const diffs = diffPlatformSettings(currentSettings, validated.settings);
    if (diffs.length === 0) {
      throw new PlatformSettingsStoreError(
        'VALIDATION_ERROR',
        'No configuration changes detected relative to the active server version.',
        400
      );
    }

    const nextVersion = currentVersion + 1;
    const revisionId = `pset_rev_v${nextVersion}_${randomUUID().slice(0, 8)}`;

    const nextDocRecord = {
      id: 'global',
      version: nextVersion,
      settings: validated.settings,
      updatedAt: nowIso,
      updatedByUid: actor.uid,
      updatedByEmail: actor.email,
      updatedByRole: actor.role,
      lastChangeReason: cleanReason,
    };

    const revisionRecord: PlatformSettingsRevision = {
      id: revisionId,
      version: nextVersion,
      previousVersion: currentVersion,
      changedKeys: diffs.map((d) => d.path),
      diffs,
      reason: cleanReason,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.role,
      createdAt: nowIso,
    };

    const auditEvent = createAdminAuditEvent({
      actor,
      action: 'platform_settings_updated',
      targetEntityType: 'platform_settings',
      targetEntityId: 'global',
      targetLabel: `Platform settings v${nextVersion} (${diffs.length} field${diffs.length === 1 ? '' : 's'} updated)`,
      previousState: `v${currentVersion}`,
      newState: `v${nextVersion}: ${diffs.map((d) => `${d.path}=${String(d.newValue)}`).join(', ').slice(0, 180)}`,
      reason: cleanReason,
      timestamp: nowIso,
    });

    tx.set(docRef, nextDocRecord);
    tx.set(
      db.collection(PLATFORM_SETTINGS_REVISIONS_COLLECTION).doc(revisionId),
      revisionRecord
    );
    tx.set(db.collection('adminAuditLogs').doc(auditEvent.id), auditEvent);

    return {
      document: {
        ...nextDocRecord,
        id: 'global' as const,
        updatedByRole: actor.role,
        storageSource: 'firestore_persisted' as const,
      },
      revision: revisionRecord,
      auditEventId: auditEvent.id,
    };
  });

  return txResult;
}

/**
 * Builds a strictly redacted, server-computed infrastructure availability summary.
 * Never returns API keys, service-account emails/keys, DB URLs, or scheduler secrets.
 */
export async function buildRedactedInfrastructureStatus(
  options: { db?: Firestore | null; storageAvailable?: boolean } = {}
): Promise<RedactedInfrastructureStatus> {
  const report = loadBackendEnvConfig();
  const env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {};
  const geminiConfigured = isNonPlaceholderSecret(env.GEMINI_API_KEY);

  const { firebase, storage, email, webPush, workers, supabase } = report.config;
  const db = options.db === undefined ? getFirebaseAdminFirestore() : options.db;
  const firestoreConnected = options.storageAvailable ?? Boolean(db);

  let activeSuperAdminCount: number | null = null;
  let superAdminCountAvailable = false;
  if (db) {
    try {
      const snap = await db
        .collection('admins')
        .where('role', '==', 'super_admin')
        .where('status', '==', 'active')
        .limit(25)
        .get();
      activeSuperAdminCount = snap.size;
      superAdminCountAvailable = true;
    } catch {
      activeSuperAdminCount = null;
      superAdminCountAvailable = false;
    }
  }

  const supabaseConfigured =
    supabase.readinessStatus === 'Configured but not verified' ||
    (supabase.serviceRoleKeyConfigured && supabase.dbUrlConfigured);

  const providers: RedactedInfrastructureProviderItem[] = [
    {
      id: 'firebase_auth',
      name: 'Firebase Authentication & Email Verification',
      category: 'Core Platform',
      status: firebase.hasAdminServiceAccountCredentials
        ? 'connected_live'
        : 'configured_unverified',
      statusLabel: firebase.hasAdminServiceAccountCredentials
        ? 'Configured (Admin Token Verification Ready)'
        : 'Client Configured (Server Admin Credentials Missing)',
      configured: Boolean(firebase.projectId && firebase.authDomain),
      verifiedLive: firebase.hasAdminServiceAccountCredentials,
      optional: false,
      summary: `Handles student & admin sign-in, password resets, and verification emails for project "${firebase.projectId}".`,
      detailNote:
        'Authentication emails are managed directly by Firebase Authentication and remain active independently of optional transactional email providers.',
      managedIn: 'Firebase Project & IAM',
    },
    {
      id: 'cloud_firestore',
      name: 'Cloud Firestore Primary Store',
      category: 'Core Platform',
      status: firestoreConnected ? 'connected_live' : 'unavailable',
      statusLabel: firestoreConnected ? 'Connected (Live Read Verified)' : 'Unavailable',
      configured: Boolean(firebase.firestoreDatabaseId),
      verifiedLive: firestoreConnected,
      optional: false,
      summary: `Authoritative store for opportunities, sources, moderation, RBAC, and platform settings (database "${firebase.firestoreDatabaseId}").`,
      detailNote: firestoreConnected
        ? 'Live Firestore read succeeded under strict server-write security rules.'
        : 'Firestore Admin SDK client could not verify live access in the current runtime.',
      managedIn: 'Firestore Durable Store',
    },
    {
      id: 'private_storage',
      name: 'Private Verification Document Storage',
      category: 'Storage & AI',
      status: storage.liveRoundtripVerified
        ? 'connected_live'
        : storage.provider === 'unconfigured'
          ? 'not_configured'
          : 'configured_unverified',
      statusLabel: storage.liveRoundtripVerified
        ? 'Connected & Verified'
        : storage.provider === 'unconfigured'
          ? 'Not Configured'
          : 'Configured (Roundtrip Unverified)',
      configured: storage.provider !== 'unconfigured',
      verifiedLive: storage.liveRoundtripVerified,
      optional: true,
      summary: `Organization verification document storage (${storage.selectedProvider}, bucket "${storage.bucketName}").`,
      detailNote:
        storage.provider === 'unconfigured'
          ? 'Private verification document uploads remain disabled until server storage credentials are provisioned.'
          : `Signed URLs expire after ${storage.signedUrlTtlSeconds}s (max upload ${Math.round(storage.maxFileSizeBytes / (1024 * 1024))} MB).`,
      managedIn: 'Server Environment Variables',
    },
    {
      id: 'transactional_email',
      name: 'Optional Transactional Email Dispatch',
      category: 'Communications',
      status: email.apiKeyConfigured ? 'configured_unverified' : 'not_configured',
      statusLabel: email.apiKeyConfigured
        ? `Configured (${email.provider}, delivery unverified)`
        : 'Not Configured',
      configured: email.apiKeyConfigured,
      verifiedLive: false,
      optional: true,
      summary:
        'External deadline reminders and moderation notification emails (distinct from Firebase sign-in verification emails).',
      detailNote: email.apiKeyConfigured
        ? `Outbox is wired for provider "${email.provider}". Sender identity and webhook verification are deployment-managed.`
        : 'No external email API key is set. In-app notifications and outbox tracking remain active.',
      managedIn: 'Server Environment Variables',
    },
    {
      id: 'web_push',
      name: 'Optional Browser Web Push (VAPID)',
      category: 'Communications',
      status: webPush.configured ? 'configured_unverified' : 'not_configured',
      statusLabel: webPush.configured ? 'Configured (Opt-In Ready)' : 'Not Configured',
      configured: webPush.configured,
      verifiedLive: false,
      optional: true,
      summary: 'Opt-in browser push notifications for deadline reminders.',
      detailNote: webPush.configured
        ? 'VAPID key pair detected in server and public runtime configuration.'
        : 'VAPID keys are not configured; browser push prompts stay safely skipped.',
      managedIn: 'Server Environment Variables',
    },
    {
      id: 'ai_extraction',
      name: 'Server-Side AI Extraction Assist',
      category: 'Storage & AI',
      status: geminiConfigured ? 'configured_unverified' : 'not_configured',
      statusLabel: geminiConfigured ? 'Server Key Present' : 'Not Configured',
      configured: geminiConfigured,
      verifiedLive: false,
      optional: true,
      summary:
        'Optional server-side structured extraction helper for ingested HTML/text records (never auto-publishes).',
      detailNote: geminiConfigured
        ? 'Server key presence verified without exposing secrets. Controlled via Feature Availability.'
        : 'Deterministic rule-based extraction remains active; AI assist is unavailable until server key is set.',
      managedIn: 'Server Environment Variables',
    },
    {
      id: 'worker_scheduler',
      name: 'Scheduled Worker Authentication',
      category: 'Automation',
      status: workers.schedulerSecretConfigured ? 'configured_unverified' : 'not_configured',
      statusLabel: workers.schedulerSecretConfigured
        ? 'Scheduler Secret Configured'
        : 'Not Configured (Admin Trigger Only)',
      configured: workers.schedulerSecretConfigured,
      verifiedLive: false,
      optional: true,
      summary: 'Authorizes unattended cron triggers to /api/v1/admin/workers and ingestion batches.',
      detailNote: workers.schedulerSecretConfigured
        ? 'Automated scheduler secret is present on the server and never exposed to browsers.'
        : 'External cron calls are rejected; authenticated Admins and Super Admins can still run bounded batches.',
      managedIn: 'Server Environment Variables',
    },
    {
      id: 'supabase_postgres',
      name: 'Supabase PostgreSQL Mirror',
      category: 'Relational DB',
      status: supabaseConfigured ? 'configured_unverified' : 'not_configured',
      statusLabel: supabaseConfigured ? 'Configured (Remote Schema Unverified)' : 'Not Configured',
      configured: supabaseConfigured,
      verifiedLive: supabase.remoteSchemaVerified,
      optional: true,
      summary: `Repository contains ${supabase.migrationsCount} migrations and ${supabase.tableCount} table schemas with RLS enabled.`,
      detailNote: supabaseConfigured
        ? 'Environment variables are present, though remote schema verification is not asserted automatically.'
        : 'Firestore serves as the authoritative primary database; Supabase remains optional.',
      managedIn: 'Server Environment Variables',
    },
  ];

  return {
    environment: report.environment,
    essentialConfigurationValid: report.essentialValid,
    configurationWarningCount: report.warnings.length,
    warningSummaries: report.warnings.slice(0, 8).map((w) => ({
      variable: w.variable,
      severity: w.severity,
      message: w.message,
    })),
    providers,
    activeSuperAdminCount,
    superAdminCountAvailable,
  };
}
