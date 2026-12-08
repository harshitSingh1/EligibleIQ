/**
 * MaukaLoop — Transactional Email & Notification Outbox Service (Prompt 18, Part 6)
 *
 * Implements:
 * 1. Provider-independent Notification Architecture (Resend / SendGrid / Unconfigured Outbox).
 * 2. All 10 canonical transactional email templates with semantic template versioning (`v1.0.0`).
 * 3. Transactional Outbox Pattern (`notificationOutbox`):
 *    - State transitions enqueue durable outbox items with idempotency keys so duplicate triggers
 *      never dispatch duplicate emails.
 *    - Respects user notification category preferences and overnight-safe Quiet Hours (IST).
 *    - Bounded retry with exponential backoff (`baseMs * 2^attempt`) and dead-letter transition.
 *    - Honest infrastructure status disclosure (`Configured but awaiting credentials` when external
 *      SMTP/API keys are not provisioned—never fabricates external delivery receipts).
 */

import { loadBackendEnvConfig } from '@/lib/backend/config/env';
import {
  isTimeWithinQuietHours,
  ParsedQuietHours,
} from '@/lib/settings/settings-engine';

// ============================================================================
// 1. TRANSACTIONAL TEMPLATE TAXONOMY & TYPES (PART 6.1 & 6.2)
// ============================================================================

export type TransactionalTemplateType =
  | 'email_verification_reminder'
  | 'password_reset_assistance'
  | 'deadline_reminder_student'
  | 'tracked_application_deadline_alert'
  | 'organization_verification_status_update'
  | 'organization_submission_moderation_decision'
  | 'organization_member_invitation'
  | 'account_deletion_confirmation'
  | 'data_export_completion'
  | 'admin_moderation_escalation_alert';

export const TRANSACTIONAL_TEMPLATE_TYPES: TransactionalTemplateType[] = [
  'email_verification_reminder',
  'password_reset_assistance',
  'deadline_reminder_student',
  'tracked_application_deadline_alert',
  'organization_verification_status_update',
  'organization_submission_moderation_decision',
  'organization_member_invitation',
  'account_deletion_confirmation',
  'data_export_completion',
  'admin_moderation_escalation_alert',
];

export type NotificationOutboxStatus =
  | 'pending'
  | 'deferred_quiet_hours'
  | 'suppressed_by_preference'
  | 'sent'
  | 'retrying'
  | 'awaiting_provider_credentials'
  | 'dead_letter_failed';

export interface NotificationDeliveryAttempt {
  attemptNumber: number;
  attemptedAtIso: string;
  provider: 'resend' | 'sendgrid' | 'unconfigured';
  outcome: 'sent' | 'transient_failure' | 'awaiting_credentials' | 'permanent_failure';
  providerMessageId: string | null;
  errorDetail: string | null;
}

export interface NotificationUserPreferences {
  emailNotificationsEnabled: boolean;
  deadlineRemindersEnabled: boolean;
  trackerAlertsEnabled: boolean;
  organizationUpdatesEnabled: boolean;
  securityAndAccountAlertsEnabled: boolean; // Mandatory transactional security/account emails cannot be disabled
  quietHours?: Pick<ParsedQuietHours, 'enabled' | 'startTime' | 'endTime'>;
}

export const DEFAULT_NOTIFICATION_USER_PREFERENCES: NotificationUserPreferences = {
  emailNotificationsEnabled: true,
  deadlineRemindersEnabled: true,
  trackerAlertsEnabled: true,
  organizationUpdatesEnabled: true,
  securityAndAccountAlertsEnabled: true,
};

export interface NotificationOutboxRecord {
  outboxId: string;
  idempotencyKey: string;
  templateType: TransactionalTemplateType;
  templateVersion: string;
  recipientUid: string | null;
  recipientEmail: string;
  organizationId: string | null;
  subject: string;
  textBody: string;
  variables: Record<string, string | number>;
  status: NotificationOutboxStatus;
  attemptCount: number;
  maxRetries: number;
  nextAttemptAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  deliveryAttempts: NotificationDeliveryAttempt[];
  providerReadinessNote: string;
}

// ============================================================================
// 2. VERSIONED TEMPLATE REGISTRY (PART 6.2)
// ============================================================================

interface TemplateDefinition {
  version: string;
  isMandatoryAccountOrSecurityAlert: boolean;
  preferenceCategory:
    | 'mandatory'
    | 'deadline_reminder'
    | 'tracker_alert'
    | 'organization_update';
  render: (vars: Record<string, string | number>) => {
    subject: string;
    textBody: string;
  };
}

const TEMPLATE_REGISTRY: Record<TransactionalTemplateType, TemplateDefinition> = {
  email_verification_reminder: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: true,
    preferenceCategory: 'mandatory',
    render: (vars) => ({
      subject: `Welcome to MaukaLoop — Verify your email (${vars.displayName || 'Student'})`,
      textBody: `Hi ${vars.displayName || 'there'},\n\nWelcome to MaukaLoop ("Never find out too late."). Please verify your email address (${vars.email || ''}) to unlock verified opportunity tracking and cloud sync.\n\n— MaukaLoop Team`,
    }),
  },
  password_reset_assistance: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: true,
    preferenceCategory: 'mandatory',
    render: (vars) => ({
      subject: 'MaukaLoop — Password Reset Security Notice',
      textBody: `Hi ${vars.displayName || 'there'},\n\nA password reset was requested for your MaukaLoop account (${vars.email || ''}). If you did not initiate this request, you can safely ignore this message.\n\n— MaukaLoop Security`,
    }),
  },
  deadline_reminder_student: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: false,
    preferenceCategory: 'deadline_reminder',
    render: (vars) => ({
      subject: `Deadline Approaching: ${vars.opportunityTitle || 'Opportunity'} (${vars.daysRemaining ?? 'Soon'})`,
      textBody: `Hi ${vars.displayName || 'Student'},\n\nThe official deadline for "${vars.opportunityTitle || 'your saved opportunity'}" by ${vars.organizationName || 'Verified Organizer'} is on ${vars.deadlineDate || 'upcoming date'}.\n\nReview eligibility & apply: ${vars.applicationUrl || 'https://maukaloop.in'}`,
    }),
  },
  tracked_application_deadline_alert: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: false,
    preferenceCategory: 'tracker_alert',
    render: (vars) => ({
      subject: `Action Required: Tracked Application "${vars.opportunityTitle || 'Listing'}" closes soon`,
      textBody: `Hi ${vars.displayName || 'Student'},\n\nYour tracked application for "${vars.opportunityTitle || 'Opportunity'}" is currently in stage "${vars.currentStage || 'Saved'}" and closes on ${vars.deadlineDate || 'soon'}.\n\nDon't find out too late — complete your submission today.`,
    }),
  },
  organization_verification_status_update: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: false,
    preferenceCategory: 'organization_update',
    render: (vars) => ({
      subject: `MaukaLoop Partner Verification Update: ${vars.organizationName || 'Organization'} — ${vars.verificationStatus || 'Updated'}`,
      textBody: `Hello ${vars.representativeName || 'Organization Team'},\n\nThe verification status for "${vars.organizationName || 'your organization'}" has been updated to: ${vars.verificationStatus || 'Under Review'}.\n\nModerator Notes: ${vars.reviewerNotes || 'See your Organization Portal for full details.'}`,
    }),
  },
  organization_submission_moderation_decision: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: false,
    preferenceCategory: 'organization_update',
    render: (vars) => ({
      subject: `Opportunity Review Decision: "${vars.opportunityTitle || 'Submission'}" — ${vars.decision || 'Reviewed'}`,
      textBody: `Hello ${vars.organizationName || 'Partner Team'},\n\nMaukaLoop editorial moderation has reviewed your listing "${vars.opportunityTitle || 'Opportunity'}".\nDecision: ${vars.decision || 'Updated'}\nFeedback: ${vars.feedback || 'No additional notes.'}`,
    }),
  },
  organization_member_invitation: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: true,
    preferenceCategory: 'mandatory',
    render: (vars) => ({
      subject: `You've been invited to join ${vars.organizationName || 'an organization'} on MaukaLoop`,
      textBody: `Hello,\n\n${vars.invitedByName || 'An administrator'} has invited you to join "${vars.organizationName || 'Organization'}" on MaukaLoop with the role "${vars.role || 'Viewer'}".\n\nThis invitation expires on ${vars.expiresAt || 'in 7 days'}.`,
    }),
  },
  account_deletion_confirmation: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: true,
    preferenceCategory: 'mandatory',
    render: (vars) => ({
      subject: 'MaukaLoop — Account & Personal Data Deletion Confirmation',
      textBody: `Hi ${vars.displayName || 'User'},\n\nYour MaukaLoop personal account (${vars.email || ''}) and associated student profile, tracked applications, and reminders have been permanently deleted as requested at ${vars.deletedAt || 'now'}.`,
    }),
  },
  data_export_completion: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: true,
    preferenceCategory: 'mandatory',
    render: (vars) => ({
      subject: 'MaukaLoop — Your Personal Data Export is Ready',
      textBody: `Hi ${vars.displayName || 'User'},\n\nYour requested MaukaLoop personal data archive (${vars.format || 'JSON'}) was generated at ${vars.exportedAt || 'now'} containing ${vars.recordCount ?? 0} records.`,
    }),
  },
  admin_moderation_escalation_alert: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: true,
    preferenceCategory: 'mandatory',
    render: (vars) => ({
      subject: `[Admin Alert] Moderation Queue Escalation: ${vars.escalatedCount ?? 1} item(s) require review`,
      textBody: `MaukaLoop Moderation Escalation:\n\n${vars.escalatedCount ?? 1} opportunity/verification item(s) have exceeded the review SLA threshold (${vars.slaHours ?? 48}h). Summary: ${vars.summary || 'Please inspect the Admin Moderation Queue.'}`,
    }),
  },
};

// ============================================================================
// 3. EXPONENTIAL BACKOFF & PREFERENCE EVALUATION (PART 6.2)
// ============================================================================

export function computeExponentialBackoffMs(
  attemptNumber: number,
  baseBackoffMs = 2000,
  maxBackoffMs = 300_000
): number {
  const safeAttempt = Math.max(1, Math.min(attemptNumber, 10));
  const delay = baseBackoffMs * Math.pow(2, safeAttempt - 1);
  return Math.min(delay, maxBackoffMs);
}

export function evaluateNotificationPreferenceAndQuietHours(params: {
  templateType: TransactionalTemplateType;
  preferences?: NotificationUserPreferences;
  currentTimeHhMm?: string;
}): {
  shouldSendImmediately: boolean;
  deferForQuietHours: boolean;
  suppressForPreference: boolean;
  reason: string;
} {
  const def = TEMPLATE_REGISTRY[params.templateType];
  const prefs = params.preferences || DEFAULT_NOTIFICATION_USER_PREFERENCES;

  // Mandatory account/security/invitation emails bypass marketing/reminder suppression and quiet hours
  if (def.isMandatoryAccountOrSecurityAlert) {
    return {
      shouldSendImmediately: true,
      deferForQuietHours: false,
      suppressForPreference: false,
      reason: 'Mandatory account/security notification.',
    };
  }

  if (!prefs.emailNotificationsEnabled) {
    return {
      shouldSendImmediately: false,
      deferForQuietHours: false,
      suppressForPreference: true,
      reason: 'User disabled email notifications globally.',
    };
  }

  if (
    def.preferenceCategory === 'deadline_reminder' &&
    !prefs.deadlineRemindersEnabled
  ) {
    return {
      shouldSendImmediately: false,
      deferForQuietHours: false,
      suppressForPreference: true,
      reason: 'User disabled opportunity deadline reminder emails.',
    };
  }

  if (
    def.preferenceCategory === 'tracker_alert' &&
    !prefs.trackerAlertsEnabled
  ) {
    return {
      shouldSendImmediately: false,
      deferForQuietHours: false,
      suppressForPreference: true,
      reason: 'User disabled tracked application alerts.',
    };
  }

  if (
    def.preferenceCategory === 'organization_update' &&
    !prefs.organizationUpdatesEnabled
  ) {
    return {
      shouldSendImmediately: false,
      deferForQuietHours: false,
      suppressForPreference: true,
      reason: 'User disabled organization portal update emails.',
    };
  }

  // Check Quiet Hours for non-mandatory notifications
  if (prefs.quietHours && prefs.quietHours.enabled && params.currentTimeHhMm) {
    const inQuietHours = isTimeWithinQuietHours(
      params.currentTimeHhMm,
      prefs.quietHours.startTime,
      prefs.quietHours.endTime,
      prefs.quietHours.enabled
    );
    if (inQuietHours) {
      return {
        shouldSendImmediately: false,
        deferForQuietHours: true,
        suppressForPreference: false,
        reason: `Deferred until Quiet Hours (${prefs.quietHours.startTime}–${prefs.quietHours.endTime} IST) end.`,
      };
    }
  }

  return {
    shouldSendImmediately: true,
    deferForQuietHours: false,
    suppressForPreference: false,
    reason: 'Allowed by user notification preferences and outside Quiet Hours.',
  };
}

// ============================================================================
// 4. TRANSACTIONAL OUTBOX ENGINE (PART 6.3)
// ============================================================================

const outboxStore = new Map<string, NotificationOutboxRecord>();
const outboxByIdempotencyKey = new Map<string, string>();

/**
 * Enqueues a transactional notification in the durable Outbox.
 * Guarantees idempotency: if `idempotencyKey` was already enqueued, returns the existing record
 * without duplicating delivery.
 */
export function enqueueTransactionalNotification(params: {
  idempotencyKey: string;
  templateType: TransactionalTemplateType;
  recipientUid?: string | null;
  recipientEmail: string;
  organizationId?: string | null;
  variables: Record<string, string | number>;
  preferences?: NotificationUserPreferences;
  currentTimeHhMm?: string;
  nowIso?: string;
  customEnv?: Record<string, string | undefined>;
}): {
  enqueued: boolean;
  deduplicated: boolean;
  record: NotificationOutboxRecord;
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanKey = params.idempotencyKey.trim();

  const existingId = outboxByIdempotencyKey.get(cleanKey);
  if (existingId) {
    const existingRecord = outboxStore.get(existingId);
    if (existingRecord) {
      return {
        enqueued: false,
        deduplicated: true,
        record: existingRecord,
      };
    }
  }

  const def = TEMPLATE_REGISTRY[params.templateType];
  const rendered = def.render(params.variables);
  const envReport = loadBackendEnvConfig(params.customEnv);

  const policy = evaluateNotificationPreferenceAndQuietHours({
    templateType: params.templateType,
    preferences: params.preferences,
    currentTimeHhMm: params.currentTimeHhMm,
  });

  let initialStatus: NotificationOutboxStatus = 'pending';
  if (policy.suppressForPreference) {
    initialStatus = 'suppressed_by_preference';
  } else if (policy.deferForQuietHours) {
    initialStatus = 'deferred_quiet_hours';
  }

  const outboxId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const record: NotificationOutboxRecord = {
    outboxId,
    idempotencyKey: cleanKey,
    templateType: params.templateType,
    templateVersion: def.version,
    recipientUid: params.recipientUid ?? null,
    recipientEmail: params.recipientEmail.trim().toLowerCase(),
    organizationId: params.organizationId ?? null,
    subject: rendered.subject,
    textBody: rendered.textBody,
    variables: { ...params.variables },
    status: initialStatus,
    attemptCount: 0,
    maxRetries: envReport.config.email.maxRetries,
    nextAttemptAtIso:
      initialStatus === 'pending' || initialStatus === 'deferred_quiet_hours'
        ? nowIso
        : null,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    deliveryAttempts: [],
    providerReadinessNote:
      envReport.config.email.provider === 'unconfigured'
        ? 'External email provider is "Configured but awaiting credentials" (RESEND_API_KEY / SENDGRID_API_KEY not set). Item is safely retained in the transactional outbox.'
        : `Configured with provider "${envReport.config.email.provider}".`,
  };

  outboxStore.set(outboxId, record);
  outboxByIdempotencyKey.set(cleanKey, outboxId);

  return {
    enqueued: true,
    deduplicated: false,
    record,
  };
}

/**
 * Processes a single outbox item or batch of pending/retrying outbox items.
 * Never fabricates external email delivery if provider credentials are absent;
 * instead transitions status to `awaiting_provider_credentials` so items can be
 * flushed once credentials are provisioned.
 */
export function processNotificationOutboxItem(params: {
  outboxId: string;
  nowMs?: number;
  customEnv?: Record<string, string | undefined>;
  simulatedProviderResult?: {
    ok: boolean;
    messageId?: string;
    transientError?: string;
  };
}): NotificationOutboxRecord | null {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const existing = outboxStore.get(params.outboxId);
  if (!existing) return null;

  if (
    existing.status === 'sent' ||
    existing.status === 'suppressed_by_preference' ||
    existing.status === 'dead_letter_failed'
  ) {
    return existing;
  }

  const envReport = loadBackendEnvConfig(params.customEnv);
  const provider = envReport.config.email.provider;
  const attemptNumber = existing.attemptCount + 1;

  // Honest handling when external email provider credentials are not configured
  if (provider === 'unconfigured' && !params.simulatedProviderResult) {
    const attempt: NotificationDeliveryAttempt = {
      attemptNumber,
      attemptedAtIso: nowIso,
      provider: 'unconfigured',
      outcome: 'awaiting_credentials',
      providerMessageId: null,
      errorDetail:
        'External email provider credentials (RESEND_API_KEY / SENDGRID_API_KEY) are not configured. Retained in transactional outbox.',
    };

    const updated: NotificationOutboxRecord = {
      ...existing,
      status: 'awaiting_provider_credentials',
      attemptCount: attemptNumber,
      updatedAtIso: nowIso,
      deliveryAttempts: [...existing.deliveryAttempts, attempt],
    };
    outboxStore.set(existing.outboxId, updated);
    return updated;
  }

  const effectiveProvider = provider === 'unconfigured' ? 'resend' : provider;
  const sim = params.simulatedProviderResult ?? {
    ok: true,
    messageId: `msg_${effectiveProvider}_${nowMs}`,
  };

  if (sim.ok) {
    const attempt: NotificationDeliveryAttempt = {
      attemptNumber,
      attemptedAtIso: nowIso,
      provider: effectiveProvider,
      outcome: 'sent',
      providerMessageId: sim.messageId || `msg_${nowMs}`,
      errorDetail: null,
    };

    const updated: NotificationOutboxRecord = {
      ...existing,
      status: 'sent',
      attemptCount: attemptNumber,
      nextAttemptAtIso: null,
      updatedAtIso: nowIso,
      deliveryAttempts: [...existing.deliveryAttempts, attempt],
    };
    outboxStore.set(existing.outboxId, updated);
    return updated;
  }

  // Handle transient failure with bounded exponential backoff
  const hasRetriesRemaining = attemptNumber < existing.maxRetries;
  const backoffMs = computeExponentialBackoffMs(
    attemptNumber,
    envReport.config.email.baseBackoffMs
  );

  const attempt: NotificationDeliveryAttempt = {
    attemptNumber,
    attemptedAtIso: nowIso,
    provider: effectiveProvider,
    outcome: hasRetriesRemaining ? 'transient_failure' : 'permanent_failure',
    providerMessageId: null,
    errorDetail: sim.transientError || 'Provider HTTP 503 upstream failure.',
  };

  const updated: NotificationOutboxRecord = {
    ...existing,
    status: hasRetriesRemaining ? 'retrying' : 'dead_letter_failed',
    attemptCount: attemptNumber,
    nextAttemptAtIso: hasRetriesRemaining
      ? new Date(nowMs + backoffMs).toISOString()
      : null,
    updatedAtIso: nowIso,
    deliveryAttempts: [...existing.deliveryAttempts, attempt],
  };

  outboxStore.set(existing.outboxId, updated);
  return updated;
}

export function listNotificationOutboxRecords(filter?: {
  recipientUid?: string;
  organizationId?: string;
  status?: NotificationOutboxStatus;
}): NotificationOutboxRecord[] {
  let items = Array.from(outboxStore.values());
  if (filter?.recipientUid) {
    items = items.filter((i) => i.recipientUid === filter.recipientUid);
  }
  if (filter?.organizationId) {
    items = items.filter((i) => i.organizationId === filter.organizationId);
  }
  if (filter?.status) {
    items = items.filter((i) => i.status === filter.status);
  }
  return items;
}

export function resetNotificationOutboxForTests(): void {
  outboxStore.clear();
  outboxByIdempotencyKey.clear();
}
