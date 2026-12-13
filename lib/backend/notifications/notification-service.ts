/**
 * MaukaLoop — Transactional Email & Notification Outbox Service (Prompt 01B.08C)
 *
 * Implements:
 * 1. Authoritative Firestore persistence for `notificationOutbox` with in-memory fallback for test environments.
 * 2. All canonical transactional email templates with semantic template versioning (`v1.0.0`).
 * 3. Transactional Outbox Pattern with idempotency keys, quiet hours evaluation, exponential backoff, and dead-letter handling.
 */

import { loadBackendEnvConfig } from '@/lib/backend/config/env';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { getPlatformSettingsForBackend } from '@/lib/backend/settings/platform-settings-store';
import {
  isTimeWithinQuietHours,
  parseQuietHoursFromProfile,
  ParsedQuietHours,
} from '@/lib/settings/settings-engine';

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
  securityAndAccountAlertsEnabled: boolean;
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
  read?: boolean;
  dismissed?: boolean;
}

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
      subject: `Welcome to EligibleIQ — Verify your email (${vars.displayName || 'Student'})`,
      textBody: `Hi ${vars.displayName || 'there'},\n\nWelcome to EligibleIQ ("Never find out too late."). Please verify your email address (${vars.email || ''}) to unlock verified opportunity tracking and cloud sync.\n\n— EligibleIQ Team`,
    }),
  },
  password_reset_assistance: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: true,
    preferenceCategory: 'mandatory',
    render: (vars) => ({
      subject: 'EligibleIQ — Password Reset Security Notice',
      textBody: `Hi ${vars.displayName || 'there'},\n\nA password reset was requested for your EligibleIQ account (${vars.email || ''}). If you did not initiate this request, you can safely ignore this message.\n\n— EligibleIQ Security`,
    }),
  },
  deadline_reminder_student: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: false,
    preferenceCategory: 'deadline_reminder',
    render: (vars) => ({
      subject: `Deadline Approaching: ${vars.opportunityTitle || 'Opportunity'} (${vars.daysRemaining ?? 'Soon'})`,
      textBody: `Hi ${vars.displayName || 'Student'},\n\nThe official deadline for "${vars.opportunityTitle || 'your saved opportunity'}" by ${vars.organizationName || 'Verified Organizer'} is on ${vars.deadlineDate || 'upcoming date'}.\n\nReview eligibility & apply: ${vars.applicationUrl || 'https://eligibleiq.in'}`,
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
      subject: `EligibleIQ Partner Verification Update: ${vars.organizationName || 'Organization'} — ${vars.verificationStatus || 'Updated'}`,
      textBody: `Hello ${vars.representativeName || 'Organization Team'},\n\nThe verification status for "${vars.organizationName || 'your organization'}" has been updated to: ${vars.verificationStatus || 'Under Review'}.\n\nModerator Notes: ${vars.reviewerNotes || 'See your Organization Portal for full details.'}`,
    }),
  },
  organization_submission_moderation_decision: {
    version: 'v1.0.0',
    isMandatoryAccountOrSecurityAlert: false,
    preferenceCategory: 'organization_update',
    render: (vars) => ({
      subject: `Opportunity Review Decision: "${vars.opportunityTitle || 'Submission'}" — ${vars.decision || 'Reviewed'}`,
      textBody: `Hello ${vars.organizationName || 'Partner Team'},\n\nEligibleIQ editorial moderation has reviewed your listing "${vars.opportunityTitle || 'Opportunity'}".\nDecision: ${vars.decision || 'Updated'}\nFeedback: ${vars.feedback || 'No additional notes.'}`,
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

const outboxStore = new Map<string, NotificationOutboxRecord>();
const outboxByIdempotencyKey = new Map<string, string>();

/**
 * Enqueues a transactional notification with awaited durable Firestore persistence.
 */
export async function enqueueTransactionalNotification(params: {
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
}): Promise<{
  enqueued: boolean;
  deduplicated: boolean;
  record: NotificationOutboxRecord;
}> {
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanKey = params.idempotencyKey.trim();

  let db: any = null;
  try {
    db = getFirebaseAdminFirestore();
  } catch {}

  if (!db && process.env.NODE_ENV === 'production') {
    throw new Error('Durable notification outbox persistence requires a configured Firestore database in production.');
  }

  // Check persistence store or in-memory test store for idempotency
  let existingRecord: NotificationOutboxRecord | null = null;
  const existingId = outboxByIdempotencyKey.get(cleanKey);
  if (existingId) {
    existingRecord = outboxStore.get(existingId) || null;
  }

  if (db && !existingRecord) {
    try {
      const snap = await db.collection('notificationOutbox').where('idempotencyKey', '==', cleanKey).limit(1).get();
      if (!snap.empty) {
        existingRecord = snap.docs[0].data() as NotificationOutboxRecord;
      }
    } catch {}
  }

  if (existingRecord) {
    return {
      enqueued: false,
      deduplicated: true,
      record: existingRecord,
    };
  }

  const def = TEMPLATE_REGISTRY[params.templateType];
  const rendered = def.render(params.variables);
  const envReport = loadBackendEnvConfig(params.customEnv);
  const platformCfg = params.customEnv
    ? null
    : await getPlatformSettingsForBackend({ db });

  const policy = evaluateNotificationPreferenceAndQuietHours({
    templateType: params.templateType,
    preferences: params.preferences,
    currentTimeHhMm: params.currentTimeHhMm,
  });

  const optionalDispatchPaused =
    platformCfg?.storageAvailable &&
    !def.isMandatoryAccountOrSecurityAlert &&
    !platformCfg.settings.communications.optionalEmailDispatchEnabled;

  let initialStatus: NotificationOutboxStatus = 'pending';
  if (policy.suppressForPreference || optionalDispatchPaused) {
    initialStatus = 'suppressed_by_preference';
  } else if (policy.deferForQuietHours) {
    initialStatus = 'deferred_quiet_hours';
  }

  const effectiveMaxRetries = platformCfg?.storageAvailable
    ? platformCfg.settings.communications.notificationMaxRetries
    : envReport.config.email.maxRetries;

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
    maxRetries: effectiveMaxRetries,
    nextAttemptAtIso:
      initialStatus === 'pending' || initialStatus === 'deferred_quiet_hours'
        ? nowIso
        : null,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    deliveryAttempts: [],
    providerReadinessNote: optionalDispatchPaused
      ? 'Optional transactional email dispatch is paused by platform communications settings; authentication and in-app notifications remain active.'
      : envReport.config.email.provider === 'unconfigured'
        ? 'Optional transactional email provider is not configured. External email dispatch is disabled; in-app notifications remain active.'
        : `Configured with provider "${envReport.config.email.provider}" (delivery unverified).`,
    read: false,
    dismissed: false,
  };

  outboxStore.set(outboxId, record);
  outboxByIdempotencyKey.set(cleanKey, outboxId);

  // Awaited durable Firestore persistence
  if (db) {
    await db.collection('notificationOutbox').doc(outboxId).set(record);
  }

  return {
    enqueued: true,
    deduplicated: false,
    record,
  };
}

export async function processNotificationOutboxItem(params: {
  outboxId: string;
  nowMs?: number;
  customEnv?: Record<string, string | undefined>;
  simulatedProviderResult?: {
    ok: boolean;
    messageId?: string;
    transientError?: string;
  };
}): Promise<NotificationOutboxRecord | null> {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  let db: any = null;
  try {
    db = getFirebaseAdminFirestore();
  } catch {}

  let existing: NotificationOutboxRecord | null = null;
  if (db) {
    const docRef = db.collection('notificationOutbox').doc(params.outboxId);
    const snap = await docRef.get();
    if (snap.exists) {
      existing = snap.data() as NotificationOutboxRecord;
    }
  }
  if (!existing) {
    existing = outboxStore.get(params.outboxId) ?? null;
  }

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

  if (provider === 'unconfigured' && !params.simulatedProviderResult) {
    const attempt: NotificationDeliveryAttempt = {
      attemptNumber,
      attemptedAtIso: nowIso,
      provider: 'unconfigured',
      outcome: 'awaiting_credentials',
      providerMessageId: null,
      errorDetail:
        'Optional transactional email provider is not configured. External email dispatch is disabled; in-app notifications remain active.',
    };

    const updated: NotificationOutboxRecord = {
      ...existing,
      status: 'awaiting_provider_credentials',
      attemptCount: attemptNumber,
      updatedAtIso: nowIso,
      deliveryAttempts: [...existing.deliveryAttempts, attempt],
    };

    if (db) {
      await db.collection('notificationOutbox').doc(params.outboxId).set(updated, { merge: true });
    }
    outboxStore.set(existing.outboxId, updated);
    return updated;
  }

  // No real delivery adapter is wired here. Never fabricate a receipt.
  if (process.env.NODE_ENV !== 'test' || !params.simulatedProviderResult) {
    throw new Error('Verified notification delivery adapter unavailable');
  }
  const effectiveProvider = provider === 'unconfigured' ? 'resend' : provider;
  const sim = params.simulatedProviderResult;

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

    if (db) {
      await db.collection('notificationOutbox').doc(params.outboxId).set(updated, { merge: true });
    }
    outboxStore.set(existing.outboxId, updated);
    return updated;
  }

  const platformCfg = params.customEnv
    ? null
    : await getPlatformSettingsForBackend({ db });
  const baseBackoffMs = platformCfg?.storageAvailable
    ? platformCfg.settings.communications.notificationBaseBackoffMs
    : envReport.config.email.baseBackoffMs;
  const hasRetriesRemaining = attemptNumber < existing.maxRetries;
  const backoffMs = computeExponentialBackoffMs(attemptNumber, baseBackoffMs);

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

  if (db) {
    await db.collection('notificationOutbox').doc(params.outboxId).set(updated, { merge: true });
  }
  outboxStore.set(existing.outboxId, updated);
  return updated;
}

export async function listNotificationOutboxRecords(filter?: {
  recipientUid?: string;
  organizationId?: string;
  status?: NotificationOutboxStatus;
}): Promise<NotificationOutboxRecord[]> {
  let db: any = null;
  try {
    db = getFirebaseAdminFirestore();
  } catch {}

  if (db) {
    try {
      let q = db.collection('notificationOutbox').limit(200);
      if (filter?.recipientUid) {
        q = q.where('recipientUid', '==', filter.recipientUid);
      }
      if (filter?.organizationId) {
        q = q.where('organizationId', '==', filter.organizationId);
      }
      if (filter?.status) {
        q = q.where('status', '==', filter.status);
      }
      const snap = await q.get();
      if (!snap.empty) {
        return snap.docs.map((d: any) => d.data() as NotificationOutboxRecord);
      }
    } catch {}
  }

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

/**
 * Enqueues a generated student digest into the existing transactional notification outbox
 * (`enqueueTransactionalNotification`) idempotently without claiming external email delivery
 * succeeded unless a provider is configured and confirms acceptance.
 */
export async function enqueueStudentDigestToOutbox(params: {
  digest: any;
  profile: any;
  currentTimeHhMm?: string;
  nowIso?: string;
  customEnv?: Record<string, string | undefined>;
}): Promise<{
  queued: boolean;
  deduplicated: boolean;
  outboxRecord: NotificationOutboxRecord | null;
  honestStatusLabel: string;
}> {
  const { digest, profile, currentTimeHhMm, nowIso, customEnv } = params;
  if (digest.isDisabled || digest.totalEntriesCount === 0) {
    return {
      queued: false,
      deduplicated: false,
      outboxRecord: null,
      honestStatusLabel: digest.isDisabled
        ? 'Digest paused by user preference'
        : 'No actionable items to enqueue for this digest window',
    };
  }

  const recipientEmail = (
    digest.studentEmail ||
    profile.email ||
    'student@eligibleiq.local'
  ).trim();

  const quietHours = parseQuietHoursFromProfile(profile);
  const enq = await enqueueTransactionalNotification({
    idempotencyKey: digest.idempotencyKey,
    templateType: 'deadline_reminder_student',
    recipientUid: digest.studentUid === 'guest' ? null : digest.studentUid,
    recipientEmail,
    variables: {
      displayName: profile.displayName || 'Student',
      opportunityTitle: `${digest.cadence} Digest (${digest.totalEntriesCount} item(s))`,
      organizationName: 'EligibleIQ Deadline Intelligence',
      daysRemaining: `${digest.sections.upcomingDeadlines.length} upcoming deadline(s)`,
      deadlineDate: digest.windowLabel,
      applicationUrl: 'https://eligibleiq.in/?tab=dashboard',
    },
    preferences: {
      emailNotificationsEnabled: true,
      deadlineRemindersEnabled: true,
      trackerAlertsEnabled: true,
      organizationUpdatesEnabled: true,
      securityAndAccountAlertsEnabled: true,
      quietHours: {
        enabled: quietHours.enabled,
        startTime: quietHours.startTime,
        endTime: quietHours.endTime,
      },
    },
    currentTimeHhMm,
    nowIso,
    customEnv,
  });

  const honestStatusLabel =
    enq.record.status === 'deferred_quiet_hours'
      ? `Queued in outbox — deferred until Quiet Hours (${quietHours.startTime}–${quietHours.endTime} IST) end`
      : enq.record.providerReadinessNote.includes('awaiting credentials')
        ? 'Queued in transactional outbox (awaiting external email provider credentials — not marked sent)'
        : `Queued for delivery (${enq.record.status})`;

  return {
    queued: enq.enqueued,
    deduplicated: enq.deduplicated,
    outboxRecord: enq.record,
    honestStatusLabel,
  };
}

