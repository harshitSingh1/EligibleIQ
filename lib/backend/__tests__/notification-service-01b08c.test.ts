import { describe, expect, it } from 'bun:test';
import {
  enqueueTransactionalNotification,
  processNotificationOutboxItem,
  listNotificationOutboxRecords,
  resetNotificationOutboxForTests,
  evaluateNotificationPreferenceAndQuietHours,
} from '@/lib/backend/notifications/notification-service';

describe('EligibleIQ 01B.08C: Durable Notifications, Preferences & Delivery Infrastructure', () => {
  it('evaluates notification preferences and quiet hours correctly', () => {
    const resQuiet = evaluateNotificationPreferenceAndQuietHours({
      templateType: 'deadline_reminder_student',
      preferences: {
        emailNotificationsEnabled: true,
        deadlineRemindersEnabled: false,
        trackerAlertsEnabled: true,
        organizationUpdatesEnabled: true,
        securityAndAccountAlertsEnabled: true,
      },
    });
    expect(resQuiet.suppressForPreference).toBe(true);

    const resMandatory = evaluateNotificationPreferenceAndQuietHours({
      templateType: 'email_verification_reminder',
      preferences: {
        emailNotificationsEnabled: false,
        deadlineRemindersEnabled: false,
        trackerAlertsEnabled: false,
        organizationUpdatesEnabled: false,
        securityAndAccountAlertsEnabled: true,
      },
    });
    expect(resMandatory.shouldSendImmediately).toBe(true);
  });

  it('enqueues notifications idempotently and deduplicates repeated keys', async () => {
    resetNotificationOutboxForTests();

    const first = await enqueueTransactionalNotification({
      idempotencyKey: 'idemp-test-1',
      templateType: 'email_verification_reminder',
      recipientUid: 'student-1',
      recipientEmail: 'student1@example.com',
      variables: { displayName: 'Aarav' },
    });

    expect(first.enqueued).toBe(true);
    expect(first.deduplicated).toBe(false);

    const second = await enqueueTransactionalNotification({
      idempotencyKey: 'idemp-test-1',
      templateType: 'email_verification_reminder',
      recipientUid: 'student-1',
      recipientEmail: 'student1@example.com',
      variables: { displayName: 'Aarav' },
    });

    expect(second.enqueued).toBe(false);
    expect(second.deduplicated).toBe(true);
    expect(second.record.outboxId).toBe(first.record.outboxId);

    resetNotificationOutboxForTests();
  });

  it('processes outbox item and transitions to awaiting_provider_credentials when unconfigured', async () => {
    resetNotificationOutboxForTests();

    const enq = await enqueueTransactionalNotification({
      idempotencyKey: 'idemp-test-2',
      templateType: 'account_deletion_confirmation',
      recipientUid: 'student-1',
      recipientEmail: 'student1@example.com',
      variables: { displayName: 'Aarav' },
    });

    const processed = await processNotificationOutboxItem({
      outboxId: enq.record.outboxId,
      customEnv: { RESEND_API_KEY: '', SENDGRID_API_KEY: '' },
    });

    expect(processed?.status).toBe('awaiting_provider_credentials');
    expect(processed?.deliveryAttempts.length).toBe(1);
    expect(processed?.deliveryAttempts[0]?.outcome).toBe('awaiting_credentials');

    resetNotificationOutboxForTests();
  });
});
