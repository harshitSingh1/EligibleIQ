/**
 * EligibleIQ - Durable Platform Settings Schema, Validation & Governance Contracts (D06.09)
 *
 * Client-safe pure domain definitions for authoritative platform configuration:
 * - Explicit allowlisted configuration sections and bounded numeric/enum/text keys
 * - Safe canonical defaults matching backend runtime behavior
 * - Strict validation and unknown-key / locked-safeguard rejection
 * - Deterministic field-level diff calculation for confirmation previews and revision logs
 * - Redacted infrastructure readiness & governance metadata types (zero raw secrets)
 */

import type { AdminRole } from '@/lib/admin/admin-engine';

// ============================================================================
// 1. CANONICAL SETTINGS SCHEMA & EXPLICIT ALLOWLIST
// ============================================================================

export type ReverificationPriorityMode =
  | 'closing_soon_first'
  | 'stale_oldest_first'
  | 'high_traffic_first';

export type PlatformAnnouncementSeverity = 'info' | 'advisory' | 'maintenance';

export interface CataloguePolicySettings {
  freshnessDueDays: number;
  staleThresholdDays: number;
  closingSoonWindowDays: number;
  moderationSlaHours: number;
  defaultExpiryGraceDays: number;
  reverificationPriorityMode: ReverificationPriorityMode;
}

export interface IngestionWorkerPolicySettings {
  defaultPollingIntervalMinutes: number;
  maxSourcesPerBatch: number;
  maxRecordsPerSource: number;
  workerBatchSizeLimit: number;
  maxWorkerItemAttempts: number;
  workerRetryBaseBackoffMs: number;
  httpProbeTimeoutMs: number;
}

export interface CommunicationsPolicySettings {
  announcementEnabled: boolean;
  announcementTitle: string;
  announcementMessage: string;
  announcementSeverity: PlatformAnnouncementSeverity;
  deadlineReminderLeadDays: number;
  optionalEmailDispatchEnabled: boolean;
  optionalWebPushDispatchEnabled: boolean;
  notificationMaxRetries: number;
  notificationBaseBackoffMs: number;
}

export interface FeatureAvailabilitySettings {
  aiExtractionAssistEnabled: boolean;
  organizationSelfSubmissionsEnabled: boolean;
  studentIssueReportingEnabled: boolean;
  publicExamPassportEnabled: boolean;
  publicCareerHubsEnabled: boolean;
}

export interface PlatformSettingsValues {
  catalogue: CataloguePolicySettings;
  ingestion: IngestionWorkerPolicySettings;
  communications: CommunicationsPolicySettings;
  features: FeatureAvailabilitySettings;
}

export type PlatformSettingsSectionKey = keyof PlatformSettingsValues;

export const ALLOWED_SETTINGS_SECTIONS: readonly PlatformSettingsSectionKey[] = [
  'catalogue',
  'ingestion',
  'communications',
  'features',
] as const;

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettingsValues = {
  catalogue: {
    freshnessDueDays: 14,
    staleThresholdDays: 30,
    closingSoonWindowDays: 7,
    moderationSlaHours: 48,
    defaultExpiryGraceDays: 7,
    reverificationPriorityMode: 'closing_soon_first',
  },
  ingestion: {
    defaultPollingIntervalMinutes: 720,
    maxSourcesPerBatch: 10,
    maxRecordsPerSource: 50,
    workerBatchSizeLimit: 25,
    maxWorkerItemAttempts: 3,
    workerRetryBaseBackoffMs: 1000,
    httpProbeTimeoutMs: 6000,
  },
  communications: {
    announcementEnabled: false,
    announcementTitle: '',
    announcementMessage: '',
    announcementSeverity: 'info',
    deadlineReminderLeadDays: 7,
    optionalEmailDispatchEnabled: true,
    optionalWebPushDispatchEnabled: false,
    notificationMaxRetries: 4,
    notificationBaseBackoffMs: 2000,
  },
  features: {
    aiExtractionAssistEnabled: false,
    organizationSelfSubmissionsEnabled: true,
    studentIssueReportingEnabled: true,
    publicExamPassportEnabled: true,
    publicCareerHubsEnabled: true,
  },
};

export interface NumericSettingBound {
  min: number;
  max: number;
  unit: string;
  label: string;
}

export const CATALOGUE_NUMERIC_BOUNDS: Record<
  Exclude<keyof CataloguePolicySettings, 'reverificationPriorityMode'>,
  NumericSettingBound
> = {
  freshnessDueDays: { min: 7, max: 30, unit: 'days', label: 'Verification due threshold' },
  staleThresholdDays: { min: 15, max: 90, unit: 'days', label: 'Stale listing threshold' },
  closingSoonWindowDays: { min: 3, max: 14, unit: 'days', label: 'Closing soon lead window' },
  moderationSlaHours: { min: 12, max: 168, unit: 'hours', label: 'Moderation review SLA' },
  defaultExpiryGraceDays: { min: 0, max: 30, unit: 'days', label: 'Post-deadline expiry grace' },
};

export const INGESTION_NUMERIC_BOUNDS: Record<
  keyof IngestionWorkerPolicySettings,
  NumericSettingBound
> = {
  defaultPollingIntervalMinutes: {
    min: 60,
    max: 10080,
    unit: 'min',
    label: 'Default source polling interval',
  },
  maxSourcesPerBatch: {
    min: 1,
    max: 25,
    unit: 'sources',
    label: 'Max sources per ingestion batch',
  },
  maxRecordsPerSource: {
    min: 5,
    max: 100,
    unit: 'records',
    label: 'Max records per source run',
  },
  workerBatchSizeLimit: {
    min: 5,
    max: 100,
    unit: 'items',
    label: 'Worker batch size limit',
  },
  maxWorkerItemAttempts: {
    min: 1,
    max: 5,
    unit: 'attempts',
    label: 'Max worker item retry attempts',
  },
  workerRetryBaseBackoffMs: {
    min: 250,
    max: 10000,
    unit: 'ms',
    label: 'Worker retry base backoff',
  },
  httpProbeTimeoutMs: {
    min: 2000,
    max: 15000,
    unit: 'ms',
    label: 'External HTTP probe timeout',
  },
};

export const COMMUNICATIONS_NUMERIC_BOUNDS: Record<
  'deadlineReminderLeadDays' | 'notificationMaxRetries' | 'notificationBaseBackoffMs',
  NumericSettingBound
> = {
  deadlineReminderLeadDays: {
    min: 1,
    max: 30,
    unit: 'days',
    label: 'Deadline reminder lead window',
  },
  notificationMaxRetries: {
    min: 1,
    max: 6,
    unit: 'retries',
    label: 'Outbox delivery max retries',
  },
  notificationBaseBackoffMs: {
    min: 500,
    max: 30000,
    unit: 'ms',
    label: 'Outbox retry base backoff',
  },
};

// ============================================================================
// 2. MANDATORY NON-OVERRIDABLE SAFEGUARDS (NEVER MUTABLE VIA SETTINGS)
// ============================================================================

export interface MandatoryPlatformSafeguard {
  key: string;
  title: string;
  enforcementState: 'Enforced' | 'Locked Disabled';
  category: 'Moderation' | 'Ingestion & Workers' | 'Governance' | 'Monetization';
  description: string;
  enforcedAt: string;
}

export const LOCKED_PLATFORM_SAFEGUARDS: readonly MandatoryPlatformSafeguard[] = [
  {
    key: 'moderatorSelfApprovalBlocked',
    title: 'Moderator self-approval protection',
    enforcementState: 'Enforced',
    category: 'Moderation',
    description:
      'Authors and submitters can never approve or publish their own opportunity listings, edits, or staged items.',
    enforcedAt: 'Server opportunity & staging moderation engines',
  },
  {
    key: 'verificationEvidenceRequiredForPublish',
    title: 'Verification evidence required before publication',
    enforcementState: 'Enforced',
    category: 'Moderation',
    description:
      'Opportunities cannot transition to Published without verified official URL checks, checklist completion, and evidence notes.',
    enforcedAt: 'Catalogue publication gate & Firestore rules',
  },
  {
    key: 'ssrfAndRobotsGuardEnforced',
    title: 'SSRF, domain allowlist & robots.txt enforcement',
    enforcementState: 'Enforced',
    category: 'Ingestion & Workers',
    description:
      'External fetches block private/loopback IP ranges, enforce approved domain/path allowlists, and honor robots.txt directives.',
    enforcedAt: 'Secure external fetch & connector transport',
  },
  {
    key: 'workerLeaseAndIdempotencyEnforced',
    title: 'Fenced worker leases, quarantine & idempotency',
    enforcementState: 'Enforced',
    category: 'Ingestion & Workers',
    description:
      'Scheduled workers acquire single-writer Firestore leases, isolate malformed payloads in staging, and never overwrite live opportunities silently.',
    enforcedAt: 'Durable worker & ingestion orchestrator',
  },
  {
    key: 'monetizationAndPaidPlansEnabled',
    title: 'Paid plans, ads & payment processing',
    enforcementState: 'Locked Disabled',
    category: 'Monetization',
    description:
      'Monetization, sponsored placements, paid tiers, and payment checkouts remain disabled until explicit platform owner approval.',
    enforcedAt: 'Monetization policy & server settings validator',
  },
  {
    key: 'lastSuperAdminProtectionEnforced',
    title: 'Last Super Admin & role elevation guard',
    enforcementState: 'Enforced',
    category: 'Governance',
    description:
      'Prevents demoting or revoking the final active Super Admin and blocks self-promotion or browser-local role overrides.',
    enforcedAt: 'Durable admin role registry & /api/v1/admin/roles',
  },
  {
    key: 'auditTrailAppendOnlyEnforced',
    title: 'Append-only administrative audit logging',
    enforcementState: 'Enforced',
    category: 'Governance',
    description:
      'Every settings update, role assignment, source transition, and publication writes an immutable audit event with actor and reason.',
    enforcedAt: 'Firestore security rules & server audit writers',
  },
  {
    key: 'clientSecretEditingBlocked',
    title: 'Deployment-managed credentials & secrets',
    enforcementState: 'Enforced',
    category: 'Governance',
    description:
      'Service accounts, API keys, database URLs, and scheduler secrets are read strictly from server environment variables and never exposed or edited in UI.',
    enforcedAt: 'Backend environment config & redacted diagnostics',
  },
] as const;

const LOCKED_MUTATION_KEY_NAMES = new Set<string>([
  'moderatorSelfApprovalBlocked',
  'verificationEvidenceRequiredForPublish',
  'ssrfAndRobotsGuardEnforced',
  'workerLeaseAndIdempotencyEnforced',
  'monetizationAndPaidPlansEnabled',
  'monetizationEnabled',
  'paidPlansEnabled',
  'adsEnabled',
  'paymentsEnabled',
  'lastSuperAdminProtectionEnforced',
  'auditTrailAppendOnlyEnforced',
  'clientSecretEditingBlocked',
  'safeguards',
  'secrets',
  'credentials',
  'env',
]);

// ============================================================================
// 3. DURABLE DOCUMENT, REVISION & INFRASTRUCTURE STATUS TYPES
// ============================================================================

export type PlatformSettingsStorageSource =
  | 'firestore_persisted'
  | 'firestore_defaults_uninitialized'
  | 'firestore_unavailable';

export interface PlatformSettingsDocument {
  id: 'global';
  version: number;
  settings: PlatformSettingsValues;
  updatedAt: string | null;
  updatedByUid: string | null;
  updatedByEmail: string | null;
  updatedByRole: AdminRole | null;
  lastChangeReason: string | null;
  storageSource: PlatformSettingsStorageSource;
  storageMessage?: string;
}

export interface PlatformSettingsDiffEntry {
  path: string;
  section: PlatformSettingsSectionKey;
  label: string;
  previousValue: string | number | boolean;
  newValue: string | number | boolean;
  formattedPrevious: string;
  formattedNew: string;
}

export interface PlatformSettingsRevision {
  id: string;
  version: number;
  previousVersion: number;
  changedKeys: string[];
  diffs: PlatformSettingsDiffEntry[];
  reason: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  createdAt: string;
}

export type ProviderAvailabilityClassification =
  | 'connected_live'
  | 'configured_unverified'
  | 'not_configured'
  | 'unavailable';

export interface RedactedInfrastructureProviderItem {
  id: string;
  name: string;
  category: 'Core Platform' | 'Storage & AI' | 'Communications' | 'Automation' | 'Relational DB';
  status: ProviderAvailabilityClassification;
  statusLabel: string;
  configured: boolean;
  verifiedLive: boolean;
  optional: boolean;
  summary: string;
  detailNote: string;
  managedIn: 'Server Environment Variables' | 'Firebase Project & IAM' | 'Firestore Durable Store';
}

export interface RedactedInfrastructureStatus {
  environment: 'development' | 'test' | 'staging' | 'production';
  essentialConfigurationValid: boolean;
  configurationWarningCount: number;
  warningSummaries: {
    variable: string;
    severity: 'info' | 'warning' | 'critical';
    message: string;
  }[];
  providers: RedactedInfrastructureProviderItem[];
  activeSuperAdminCount: number | null;
  superAdminCountAvailable: boolean;
}

export interface AdminSettingsApiResponse {
  document: PlatformSettingsDocument;
  revisions: PlatformSettingsRevision[];
  safeguards: readonly MandatoryPlatformSafeguard[];
  infrastructure: RedactedInfrastructureStatus;
  canEdit: boolean;
  actorRole: AdminRole;
}

// ============================================================================
// 4. CLONING, VALIDATION & DIFF ENGINE
// ============================================================================

export function clonePlatformSettings(
  source: PlatformSettingsValues = DEFAULT_PLATFORM_SETTINGS
): PlatformSettingsValues {
  return {
    catalogue: { ...source.catalogue },
    ingestion: { ...source.ingestion },
    communications: { ...source.communications },
    features: { ...source.features },
  };
}

const DANGEROUS_TEXT_PATTERN =
  /<\s*script\b|javascript\s*:|data\s*:\s*text\/html|on(?:error|load|click|mouseover)\s*=|<\s*iframe\b/i;

function sanitizeSettingText(value: unknown, maxLen: number): {
  ok: boolean;
  cleaned: string;
  error?: string;
} {
  if (typeof value !== 'string') {
    return { ok: false, cleaned: '', error: 'Value must be text.' };
  }
  const normalized = value.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
  if (DANGEROUS_TEXT_PATTERN.test(normalized) || /[<>]/.test(normalized)) {
    return {
      ok: false,
      cleaned: '',
      error: 'HTML tags or script-like expressions are not allowed in platform notices.',
    };
  }
  if (normalized.length > maxLen) {
    return {
      ok: false,
      cleaned: normalized.slice(0, maxLen),
      error: `Text must be ${maxLen} characters or fewer.`,
    };
  }
  return { ok: true, cleaned: normalized };
}

function assertFiniteBoundedInt(
  raw: unknown,
  bound: NumericSettingBound,
  errors: string[]
): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    errors.push(`${bound.label} must be a whole number between ${bound.min} and ${bound.max}.`);
    return null;
  }
  if (raw < bound.min || raw > bound.max) {
    errors.push(
      `${bound.label} must be between ${bound.min} and ${bound.max} ${bound.unit}.`
    );
    return null;
  }
  return raw;
}

export function validatePlatformSettingsInput(
  rawInput: unknown,
  baseSettings: PlatformSettingsValues = DEFAULT_PLATFORM_SETTINGS
): {
  valid: boolean;
  settings: PlatformSettingsValues;
  errors: string[];
} {
  const errors: string[] = [];
  const next = clonePlatformSettings(baseSettings);

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return {
      valid: false,
      settings: next,
      errors: ['Settings payload must be a JSON object.'],
    };
  }

  const record = rawInput as Record<string, unknown>;
  for (const topKey of Object.keys(record)) {
    if (LOCKED_MUTATION_KEY_NAMES.has(topKey)) {
      errors.push(
        `Setting "${topKey}" is a mandatory system safeguard or deployment control and cannot be edited.`
      );
      continue;
    }
    if (!ALLOWED_SETTINGS_SECTIONS.includes(topKey as PlatformSettingsSectionKey)) {
      errors.push(`Unknown settings section "${topKey}".`);
    }
  }

  // 1. Catalogue section
  if (record.catalogue !== undefined) {
    if (!record.catalogue || typeof record.catalogue !== 'object' || Array.isArray(record.catalogue)) {
      errors.push('Section "catalogue" must be an object.');
    } else {
      const cat = record.catalogue as Record<string, unknown>;
      const allowedCatKeys = new Set([
        'freshnessDueDays',
        'staleThresholdDays',
        'closingSoonWindowDays',
        'moderationSlaHours',
        'defaultExpiryGraceDays',
        'reverificationPriorityMode',
      ]);
      for (const key of Object.keys(cat)) {
        if (!allowedCatKeys.has(key)) {
          errors.push(`Unknown catalogue policy key "${key}".`);
        }
      }
      if (cat.freshnessDueDays !== undefined) {
        const val = assertFiniteBoundedInt(cat.freshnessDueDays, CATALOGUE_NUMERIC_BOUNDS.freshnessDueDays, errors);
        if (val !== null) next.catalogue.freshnessDueDays = val;
      }
      if (cat.staleThresholdDays !== undefined) {
        const val = assertFiniteBoundedInt(cat.staleThresholdDays, CATALOGUE_NUMERIC_BOUNDS.staleThresholdDays, errors);
        if (val !== null) next.catalogue.staleThresholdDays = val;
      }
      if (cat.closingSoonWindowDays !== undefined) {
        const val = assertFiniteBoundedInt(cat.closingSoonWindowDays, CATALOGUE_NUMERIC_BOUNDS.closingSoonWindowDays, errors);
        if (val !== null) next.catalogue.closingSoonWindowDays = val;
      }
      if (cat.moderationSlaHours !== undefined) {
        const val = assertFiniteBoundedInt(cat.moderationSlaHours, CATALOGUE_NUMERIC_BOUNDS.moderationSlaHours, errors);
        if (val !== null) next.catalogue.moderationSlaHours = val;
      }
      if (cat.defaultExpiryGraceDays !== undefined) {
        const val = assertFiniteBoundedInt(cat.defaultExpiryGraceDays, CATALOGUE_NUMERIC_BOUNDS.defaultExpiryGraceDays, errors);
        if (val !== null) next.catalogue.defaultExpiryGraceDays = val;
      }
      if (cat.reverificationPriorityMode !== undefined) {
        if (
          cat.reverificationPriorityMode === 'closing_soon_first' ||
          cat.reverificationPriorityMode === 'stale_oldest_first' ||
          cat.reverificationPriorityMode === 'high_traffic_first'
        ) {
          next.catalogue.reverificationPriorityMode = cat.reverificationPriorityMode;
        } else {
          errors.push('Invalid reverification priority mode.');
        }
      }
    }
  }

  if (next.catalogue.staleThresholdDays < next.catalogue.freshnessDueDays + 7) {
    errors.push(
      'Stale listing threshold must be at least 7 days greater than verification due threshold.'
    );
  }

  // 2. Ingestion & Workers section
  if (record.ingestion !== undefined) {
    if (!record.ingestion || typeof record.ingestion !== 'object' || Array.isArray(record.ingestion)) {
      errors.push('Section "ingestion" must be an object.');
    } else {
      const ing = record.ingestion as Record<string, unknown>;
      const allowedIngKeys = new Set(Object.keys(INGESTION_NUMERIC_BOUNDS));
      for (const key of Object.keys(ing)) {
        if (!allowedIngKeys.has(key)) {
          errors.push(`Unknown ingestion policy key "${key}".`);
        }
      }
      for (const key of Object.keys(INGESTION_NUMERIC_BOUNDS) as (keyof IngestionWorkerPolicySettings)[]) {
        if (ing[key] !== undefined) {
          const val = assertFiniteBoundedInt(ing[key], INGESTION_NUMERIC_BOUNDS[key], errors);
          if (val !== null) next.ingestion[key] = val;
        }
      }
    }
  }

  // 3. Communications section
  if (record.communications !== undefined) {
    if (!record.communications || typeof record.communications !== 'object' || Array.isArray(record.communications)) {
      errors.push('Section "communications" must be an object.');
    } else {
      const com = record.communications as Record<string, unknown>;
      const allowedComKeys = new Set([
        'announcementEnabled',
        'announcementTitle',
        'announcementMessage',
        'announcementSeverity',
        'deadlineReminderLeadDays',
        'optionalEmailDispatchEnabled',
        'optionalWebPushDispatchEnabled',
        'notificationMaxRetries',
        'notificationBaseBackoffMs',
      ]);
      for (const key of Object.keys(com)) {
        if (!allowedComKeys.has(key)) {
          errors.push(`Unknown communications policy key "${key}".`);
        }
      }
      if (com.announcementEnabled !== undefined) {
        if (typeof com.announcementEnabled !== 'boolean') {
          errors.push('Announcement enabled flag must be true or false.');
        } else {
          next.communications.announcementEnabled = com.announcementEnabled;
        }
      }
      if (com.announcementTitle !== undefined) {
        const res = sanitizeSettingText(com.announcementTitle, 120);
        if (!res.ok) errors.push(`Announcement title: ${res.error}`);
        else next.communications.announcementTitle = res.cleaned;
      }
      if (com.announcementMessage !== undefined) {
        const res = sanitizeSettingText(com.announcementMessage, 400);
        if (!res.ok) errors.push(`Announcement message: ${res.error}`);
        else next.communications.announcementMessage = res.cleaned;
      }
      if (com.announcementSeverity !== undefined) {
        if (
          com.announcementSeverity === 'info' ||
          com.announcementSeverity === 'advisory' ||
          com.announcementSeverity === 'maintenance'
        ) {
          next.communications.announcementSeverity = com.announcementSeverity;
        } else {
          errors.push('Announcement severity must be info, advisory, or maintenance.');
        }
      }
      if (com.deadlineReminderLeadDays !== undefined) {
        const val = assertFiniteBoundedInt(
          com.deadlineReminderLeadDays,
          COMMUNICATIONS_NUMERIC_BOUNDS.deadlineReminderLeadDays,
          errors
        );
        if (val !== null) next.communications.deadlineReminderLeadDays = val;
      }
      if (com.optionalEmailDispatchEnabled !== undefined) {
        if (typeof com.optionalEmailDispatchEnabled !== 'boolean') {
          errors.push('Optional transactional email flag must be true or false.');
        } else {
          next.communications.optionalEmailDispatchEnabled = com.optionalEmailDispatchEnabled;
        }
      }
      if (com.optionalWebPushDispatchEnabled !== undefined) {
        if (typeof com.optionalWebPushDispatchEnabled !== 'boolean') {
          errors.push('Optional Web Push dispatch flag must be true or false.');
        } else {
          next.communications.optionalWebPushDispatchEnabled = com.optionalWebPushDispatchEnabled;
        }
      }
      if (com.notificationMaxRetries !== undefined) {
        const val = assertFiniteBoundedInt(
          com.notificationMaxRetries,
          COMMUNICATIONS_NUMERIC_BOUNDS.notificationMaxRetries,
          errors
        );
        if (val !== null) next.communications.notificationMaxRetries = val;
      }
      if (com.notificationBaseBackoffMs !== undefined) {
        const val = assertFiniteBoundedInt(
          com.notificationBaseBackoffMs,
          COMMUNICATIONS_NUMERIC_BOUNDS.notificationBaseBackoffMs,
          errors
        );
        if (val !== null) next.communications.notificationBaseBackoffMs = val;
      }
    }
  }

  if (next.communications.announcementEnabled) {
    if (next.communications.announcementTitle.length < 3) {
      errors.push('An active platform notice requires a title of at least 3 characters.');
    }
    if (next.communications.announcementMessage.length < 10) {
      errors.push('An active platform notice requires a message of at least 10 characters.');
    }
  }

  // 4. Feature Availability section
  if (record.features !== undefined) {
    if (!record.features || typeof record.features !== 'object' || Array.isArray(record.features)) {
      errors.push('Section "features" must be an object.');
    } else {
      const feat = record.features as Record<string, unknown>;
      const allowedFeatKeys: readonly (keyof FeatureAvailabilitySettings)[] = [
        'aiExtractionAssistEnabled',
        'organizationSelfSubmissionsEnabled',
        'studentIssueReportingEnabled',
        'publicExamPassportEnabled',
        'publicCareerHubsEnabled',
      ];
      for (const key of Object.keys(feat)) {
        if (LOCKED_MUTATION_KEY_NAMES.has(key)) {
          errors.push(
            `Feature "${key}" is permanently locked disabled and cannot be enabled.`
          );
          continue;
        }
        if (!allowedFeatKeys.includes(key as keyof FeatureAvailabilitySettings)) {
          errors.push(`Unknown feature toggle "${key}".`);
        }
      }
      for (const key of allowedFeatKeys) {
        if (feat[key] !== undefined) {
          if (typeof feat[key] !== 'boolean') {
            errors.push(`Feature "${key}" must be true or false.`);
          } else {
            next.features[key] = feat[key] as boolean;
          }
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    settings: next,
    errors,
  };
}

/**
 * Hydrates stored Firestore document data onto safe defaults, ignoring unknown legacy keys
 * while guaranteeing canonical typed structure.
 */
export function normalizeStoredPlatformSettings(raw: unknown): PlatformSettingsValues {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return clonePlatformSettings(DEFAULT_PLATFORM_SETTINGS);
  }
  const rawObj = raw as Record<string, unknown>;
  const safeSlice: Record<string, unknown> = {};
  for (const section of ALLOWED_SETTINGS_SECTIONS) {
    if (rawObj[section] && typeof rawObj[section] === 'object' && !Array.isArray(rawObj[section])) {
      const sectionObj = rawObj[section] as Record<string, unknown>;
      const allowedKeys = Object.keys(DEFAULT_PLATFORM_SETTINGS[section]);
      const cleanSection: Record<string, unknown> = {};
      for (const k of allowedKeys) {
        if (sectionObj[k] !== undefined) {
          cleanSection[k] = sectionObj[k];
        }
      }
      safeSlice[section] = cleanSection;
    }
  }
  const validated = validatePlatformSettingsInput(safeSlice, DEFAULT_PLATFORM_SETTINGS);
  return validated.valid ? validated.settings : clonePlatformSettings(DEFAULT_PLATFORM_SETTINGS);
}

const SETTING_FIELD_LABELS: Record<string, { label: string; unit?: string }> = {
  'catalogue.freshnessDueDays': { label: 'Verification due threshold', unit: 'days' },
  'catalogue.staleThresholdDays': { label: 'Stale listing threshold', unit: 'days' },
  'catalogue.closingSoonWindowDays': { label: 'Closing soon lead window', unit: 'days' },
  'catalogue.moderationSlaHours': { label: 'Moderation review SLA', unit: 'hours' },
  'catalogue.defaultExpiryGraceDays': { label: 'Post-deadline expiry grace', unit: 'days' },
  'catalogue.reverificationPriorityMode': { label: 'Re-verification priority mode' },
  'ingestion.defaultPollingIntervalMinutes': { label: 'Default source polling interval', unit: 'min' },
  'ingestion.maxSourcesPerBatch': { label: 'Max sources per batch', unit: 'sources' },
  'ingestion.maxRecordsPerSource': { label: 'Max records per source run', unit: 'records' },
  'ingestion.workerBatchSizeLimit': { label: 'Worker batch size limit', unit: 'items' },
  'ingestion.maxWorkerItemAttempts': { label: 'Max worker item attempts', unit: 'attempts' },
  'ingestion.workerRetryBaseBackoffMs': { label: 'Worker retry base backoff', unit: 'ms' },
  'ingestion.httpProbeTimeoutMs': { label: 'External HTTP probe timeout', unit: 'ms' },
  'communications.announcementEnabled': { label: 'Platform notice banner enabled' },
  'communications.announcementTitle': { label: 'Platform notice title' },
  'communications.announcementMessage': { label: 'Platform notice message' },
  'communications.announcementSeverity': { label: 'Platform notice severity' },
  'communications.deadlineReminderLeadDays': { label: 'Deadline reminder lead window', unit: 'days' },
  'communications.optionalEmailDispatchEnabled': { label: 'Optional transactional email dispatch' },
  'communications.optionalWebPushDispatchEnabled': { label: 'Optional Web Push dispatch' },
  'communications.notificationMaxRetries': { label: 'Outbox max retries', unit: 'retries' },
  'communications.notificationBaseBackoffMs': { label: 'Outbox retry base backoff', unit: 'ms' },
  'features.aiExtractionAssistEnabled': { label: 'AI extraction assist for ingestion' },
  'features.organizationSelfSubmissionsEnabled': { label: 'Organization portal submissions' },
  'features.studentIssueReportingEnabled': { label: 'Student issue reporting' },
  'features.publicExamPassportEnabled': { label: 'Public Exam Passport workspace' },
  'features.publicCareerHubsEnabled': { label: 'Public Career Pathways & Hubs' },
};

function formatSettingDisplayValue(
  path: string,
  val: string | number | boolean
): string {
  if (typeof val === 'boolean') return val ? 'Enabled' : 'Disabled';
  if (typeof val === 'string') {
    if (!val.trim()) return 'Empty';
    if (val === 'closing_soon_first') return 'Closing soon first';
    if (val === 'stale_oldest_first') return 'Oldest stale first';
    if (val === 'high_traffic_first') return 'High demand first';
    if (val === 'info') return 'Informational';
    if (val === 'advisory') return 'Advisory';
    if (val === 'maintenance') return 'Maintenance';
    return val;
  }
  const unit = SETTING_FIELD_LABELS[path]?.unit;
  return unit ? `${val} ${unit}` : String(val);
}

export function diffPlatformSettings(
  previous: PlatformSettingsValues,
  next: PlatformSettingsValues
): PlatformSettingsDiffEntry[] {
  const diffs: PlatformSettingsDiffEntry[] = [];

  for (const section of ALLOWED_SETTINGS_SECTIONS) {
    const prevSec = previous[section] as unknown as Record<string, string | number | boolean>;
    const nextSec = next[section] as unknown as Record<string, string | number | boolean>;
    for (const key of Object.keys(prevSec)) {
      const prevVal = prevSec[key];
      const nextVal = nextSec[key];
      if (prevVal !== nextVal) {
        const path = `${section}.${key}`;
        const meta = SETTING_FIELD_LABELS[path];
        diffs.push({
          path,
          section,
          label: meta?.label || key,
          previousValue: prevVal,
          newValue: nextVal,
          formattedPrevious: formatSettingDisplayValue(path, prevVal),
          formattedNew: formatSettingDisplayValue(path, nextVal),
        });
      }
    }
  }

  return diffs;
}
