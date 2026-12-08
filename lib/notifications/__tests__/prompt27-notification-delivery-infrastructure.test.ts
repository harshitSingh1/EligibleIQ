import { describe, expect, it } from 'bun:test';
import {
  EmailNotificationAdapter,
  IndianDltSmsAdapter,
  WebPushNotificationAdapter,
  WhatsAppCloudApiAdapter,
  validateTraiDltCompliance,
  validateWhatsAppCompliance,
  evaluateStudentChannelAuthorization,
  executeMultiChannelDispatch,
  verifyProviderWebhookSignature,
  StudentConsentProfile,
  MultiChannelDispatchPayload,
} from '@/lib/notifications/notification-delivery-engine';

describe('Prompt 27 — Production Multi-Channel Notification Delivery Infrastructure', () => {
  const sampleStudent: StudentConsentProfile = {
    studentUid: 'uid-student-1',
    email: 'student@maukaloop.in',
    phone: '+919876543210',
    isEmailVerified: true,
    isPhoneVerified: true,
    globalUnsubscribe: false,
    quietHours: {
      enabled: false,
      start: '22:00',
      end: '07:00',
    },
    channelConsents: {
      email_reminders: {
        channel: 'email',
        category: 'reminders',
        isOptedIn: true,
        consentSource: 'settings_panel',
        policyVersion: '2026.1',
      },
      sms_reminders: {
        channel: 'sms',
        category: 'reminders',
        isOptedIn: true,
        consentSource: 'explicit_checkbox',
        policyVersion: '2026.1',
      },
      push_reminders: {
        channel: 'push',
        category: 'reminders',
        isOptedIn: true,
        consentSource: 'settings_panel',
        policyVersion: '2026.1',
      },
      whatsapp_reminders: {
        channel: 'whatsapp',
        category: 'reminders',
        isOptedIn: true,
        consentSource: 'explicit_checkbox',
        policyVersion: '2026.1',
      },
    },
  };

  it('reports truthful awaiting_credentials when external API keys are not provisioned (never simulates fake delivery)', async () => {
    const unconfiguredEmail = new EmailNotificationAdapter({
      provider: 'unconfigured',
      fromEmail: 'notifications@maukaloop.in',
      fromName: 'MaukaLoop',
    });
    expect(unconfiguredEmail.getReadinessStatus().configured).toBe(false);

    const res = await unconfiguredEmail.deliver({
      outboxId: 'out_1',
      recipientUid: 'uid-student-1',
      recipientEmail: 'student@maukaloop.in',
      channel: 'email',
      category: 'deadline_reminder',
      priority: 'high',
      subject: 'ISRO Deadline Reminder',
      renderedBody: 'Applications close tomorrow.',
    });

    expect(res.status).toBe('awaiting_credentials');
    expect(res.provider).toBe('unconfigured');
    expect(res.isRetryable).toBe(true);
  });

  it('strictly blocks Indian SMS delivery when mandatory TRAI DLT Entity ID or approved template ID is missing', () => {
    // 1. Missing Entity ID
    const noEntityCompliance = validateTraiDltCompliance({
      config: {
        provider: 'msg91',
        apiKey: 'test_sms_key',
        defaultSenderHeader: 'MAUKAL',
      },
      payload: {
        outboxId: 'sms_1',
        recipientUid: 'uid-student-1',
        recipientPhone: '+919876543210',
        channel: 'sms',
        category: 'deadline_reminder',
        priority: 'high',
        subject: 'Deadline',
        renderedBody: 'Test SMS body',
        dltTemplateId: '12071617283928192',
      },
    });
    expect(noEntityCompliance.allowed).toBe(false);
    expect(noEntityCompliance.reason).toContain('TRAI/DLT Compliance Block');

    // 2. Missing approved template ID
    const noTemplateCompliance = validateTraiDltCompliance({
      config: {
        provider: 'msg91',
        apiKey: 'test_sms_key',
        entityId: '1701159827364528',
        defaultSenderHeader: 'MAUKAL',
      },
      payload: {
        outboxId: 'sms_2',
        recipientUid: 'uid-student-1',
        recipientPhone: '+919876543210',
        channel: 'sms',
        category: 'deadline_reminder',
        priority: 'high',
        subject: 'Deadline',
        renderedBody: 'Test SMS body',
      },
    });
    expect(noTemplateCompliance.allowed).toBe(false);
    expect(noTemplateCompliance.reason).toContain('approved DLT Content Template ID');

    // 3. Fully compliant TRAI DLT payload
    const compliant = validateTraiDltCompliance({
      config: {
        provider: 'msg91',
        apiKey: 'test_sms_key',
        entityId: '1701159827364528',
        defaultSenderHeader: 'MAUKAL',
      },
      payload: {
        outboxId: 'sms_3',
        recipientUid: 'uid-student-1',
        recipientPhone: '+919876543210',
        channel: 'sms',
        category: 'deadline_reminder',
        priority: 'high',
        subject: 'Deadline',
        renderedBody: 'Your ISRO application closes in 24 hours. Submit on nrsc.gov.in - MaukaLoop',
        dltTemplateId: '12071617283928192',
      },
    });
    expect(compliant.allowed).toBe(true);
    expect(compliant.senderHeader).toBe('MAUKAL');
    expect(compliant.dltEntityId).toBe('1701159827364528');
  });

  it('enforces WhatsApp opt-in consent and mandates approved templates outside 24h messaging window', () => {
    // 1. Blocked without explicit opt-in
    const noOptIn = validateWhatsAppCompliance({
      config: {
        phoneNumberId: '1092837465',
        accessToken: 'test_wa_token',
      },
      payload: {
        outboxId: 'wa_1',
        recipientUid: 'uid-student-1',
        recipientPhone: '+919876543210',
        channel: 'whatsapp',
        category: 'deadline_reminder',
        priority: 'high',
        subject: 'Deadline',
        renderedBody: 'Deadline reminder body',
      },
      hasExplicitOptIn: false,
    });
    expect(noOptIn.allowed).toBe(false);
    expect(noOptIn.reason).toContain('explicit opt-in consent');

    // 2. Blocked outside 24h window if template name is missing
    const outsideWindowNoTemplate = validateWhatsAppCompliance({
      config: {
        phoneNumberId: '1092837465',
        accessToken: 'test_wa_token',
      },
      payload: {
        outboxId: 'wa_2',
        recipientUid: 'uid-student-1',
        recipientPhone: '+919876543210',
        channel: 'whatsapp',
        category: 'deadline_reminder',
        priority: 'high',
        subject: 'Deadline',
        renderedBody: 'Free-form text message without template',
      },
      hasExplicitOptIn: true,
      hasPriorUserMessageWithin24h: false,
    });
    expect(outsideWindowNoTemplate.allowed).toBe(false);
    expect(outsideWindowNoTemplate.reason).toContain('must use an approved WhatsApp message template');

    // 3. Compliant WhatsApp template message
    const compliantWA = validateWhatsAppCompliance({
      config: {
        phoneNumberId: '1092837465',
        accessToken: 'test_wa_token',
      },
      payload: {
        outboxId: 'wa_3',
        recipientUid: 'uid-student-1',
        recipientPhone: '+919876543210',
        channel: 'whatsapp',
        category: 'deadline_reminder',
        priority: 'high',
        subject: 'Deadline',
        renderedBody: 'Template reminder body',
        whatsappTemplateName: 'maukaloop_deadline_reminder_v1',
      },
      hasExplicitOptIn: true,
      hasPriorUserMessageWithin24h: false,
    });
    expect(compliantWA.allowed).toBe(true);
    expect(compliantWA.useTemplateMessage).toBe(true);
  });

  it('enforces student consent, quiet hours, and global unsubscribe across channels', () => {
    // 1. Global unsubscribe blocks reminders
    const unsubscribedStudent: StudentConsentProfile = {
      ...sampleStudent,
      globalUnsubscribe: true,
    };
    const resUnsub = evaluateStudentChannelAuthorization({
      student: unsubscribedStudent,
      channel: 'email',
      category: 'deadline_reminder',
      priority: 'high',
    });
    expect(resUnsub.allowed).toBe(false);
    expect(resUnsub.suppressReason).toContain('global unsubscribe');

    // 2. Security alerts bypass global unsubscribe (mandatory transactional alert)
    const resSecurity = evaluateStudentChannelAuthorization({
      student: unsubscribedStudent,
      channel: 'email',
      category: 'security_alert',
      priority: 'critical',
    });
    expect(resSecurity.allowed).toBe(true);

    // 3. In-app notifications are independent of external opt-outs
    const resInApp = evaluateStudentChannelAuthorization({
      student: unsubscribedStudent,
      channel: 'in_app',
      category: 'deadline_reminder',
      priority: 'normal',
    });
    expect(resInApp.allowed).toBe(true);

    // 4. Overnight Quiet Hours suppresses non-critical external alerts
    const quietStudent: StudentConsentProfile = {
      ...sampleStudent,
      quietHours: {
        enabled: true,
        start: '22:00',
        end: '07:00',
      },
    };
    // 23:30 IST is during quiet hours
    const midnightIstMs = new Date('2026-11-06T18:00:00Z').getTime(); // 23:30 IST (+5:30)
    const resQuiet = evaluateStudentChannelAuthorization({
      student: quietStudent,
      channel: 'email',
      category: 'deadline_reminder',
      priority: 'normal',
      nowMs: midnightIstMs,
    });
    expect(resQuiet.allowed).toBe(false);
    expect(resQuiet.isQuietHoursBlocked).toBe(true);

    // Critical priority overrides quiet hours
    const resCritical = evaluateStudentChannelAuthorization({
      student: quietStudent,
      channel: 'email',
      category: 'deadline_reminder',
      priority: 'critical',
      nowMs: midnightIstMs,
    });
    expect(resCritical.allowed).toBe(true);
  });

  it('verifies signed webhook signatures from Resend and WhatsApp and rejects spoofed requests', () => {
    const rawBody = JSON.stringify({ event: 'email.delivered', message_id: 'msg_992' });
    const secret = 'webhook_secret_key_123';

    // 1. WhatsApp sha256 signature verification
    const crypto = require('node:crypto');
    const validWaSig = `sha256=${crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex')}`;

    const waVerify = verifyProviderWebhookSignature({
      provider: 'whatsapp',
      signatureHeader: validWaSig,
      rawPayload: rawBody,
      signingSecret: secret,
    });
    expect(waVerify.valid).toBe(true);

    // 2. Reject tampered signature
    const tamperedVerify = verifyProviderWebhookSignature({
      provider: 'whatsapp',
      signatureHeader: 'sha256=invalid_tampered_hash',
      rawPayload: rawBody,
      signingSecret: secret,
    });
    expect(tamperedVerify.valid).toBe(false);

    // 3. Reject missing signature header
    const missingVerify = verifyProviderWebhookSignature({
      provider: 'resend',
      signatureHeader: null,
      rawPayload: rawBody,
      signingSecret: secret,
    });
    expect(missingVerify.valid).toBe(false);
  });
});
