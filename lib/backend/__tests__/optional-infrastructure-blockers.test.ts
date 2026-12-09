import { describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import {
  OPTIONAL_INFRASTRUCTURE_ENV_VARS,
  loadBackendEnvConfig,
} from '@/lib/backend/config/env';
import {
  getVerificationStorageAvailability,
  uploadVerificationDocumentWithFirebaseBucketSync,
} from '@/lib/backend/storage/storage-service';
import {
  EmailNotificationAdapter,
  IndianDltSmsAdapter,
  WebPushNotificationAdapter,
  WhatsAppCloudApiAdapter,
  executeMultiChannelDispatch,
  type MultiChannelDispatchPayload,
  type StudentConsentProfile,
} from '@/lib/notifications/notification-delivery-engine';
import {
  getNotificationChannelCapabilities,
  isClientWebPushConfigured,
} from '@/lib/settings/settings-engine';
import { computeSystemMonitoringReport } from '@/lib/analytics/analytics-engine';
import { GET as healthGet } from '@/app/api/v1/health/route';
import { POST as webhookPost } from '@/app/api/v1/notifications/webhooks/[provider]/route';
import type { TokenVerificationResult } from '@/lib/backend/auth/auth-service';
import type { OrganizationMemberRecord } from '@/lib/organizations/organization-engine';

describe('Optional Infrastructure Blockers Removal', () => {
  it('treats all 8 optional infrastructure env vars as strictly optional without blocking startup', () => {
    expect(OPTIONAL_INFRASTRUCTURE_ENV_VARS).toEqual([
      'PRIVATE_STORAGE_ACCESS_KEY_ID',
      'PRIVATE_STORAGE_SECRET_ACCESS_KEY',
      'RESEND_API_KEY',
      'RESEND_WEBHOOK_SECRET',
      'SENDGRID_API_KEY',
      'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
      'VAPID_PRIVATE_KEY',
      'VAPID_SUBJECT',
    ]);

    const report = loadBackendEnvConfig({
      NODE_ENV: 'development',
      NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
    });

    expect(report.valid).toBe(true);
    expect(report.essentialValid).toBe(true);
    expect(report.config.email.optional).toBe(true);
    expect(report.config.email.enabled).toBe(false);
    expect(report.config.email.status).toBe('not_configured');
    expect(report.config.webPush.optional).toBe(true);
    expect(report.config.webPush.enabled).toBe(false);
    expect(report.config.webPush.configured).toBe(false);
    expect(report.config.webPush.status).toBe('not_configured');
    expect(report.config.webPush.readinessStatus).toBe('Not configured');
    expect(report.optionalIntegrations.transactionalEmail.status).toBe('not_configured');
    expect(report.optionalIntegrations.webPush.status).toBe('not_configured');

    const optionalWarnings = report.warnings.filter(
      (w) =>
        w.variable.includes('RESEND') ||
        w.variable.includes('SENDGRID') ||
        w.variable.includes('VAPID') ||
        w.variable.includes('PRIVATE_STORAGE_ACCESS_KEY')
    );
    expect(optionalWarnings).toHaveLength(0);
  });

  it('validates optional credentials only when their integration is explicitly enabled or partially configured', () => {
    const partialPush = loadBackendEnvConfig({
      NODE_ENV: 'production',
      NEXT_PUBLIC_VAPID_PUBLIC_KEY:
        'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
    });
    expect(partialPush.essentialValid).toBe(true);
    expect(partialPush.config.webPush.configured).toBe(false);
    expect(partialPush.warnings.some((w) => w.variable.includes('VAPID'))).toBe(true);

    const explicitS3 = loadBackendEnvConfig({
      NODE_ENV: 'production',
      PRIVATE_STORAGE_PROVIDER: 's3_compatible',
    });
    expect(explicitS3.essentialValid).toBe(true);
    expect(
      explicitS3.warnings.some((w) =>
        w.variable.includes('PRIVATE_STORAGE_ACCESS_KEY_ID')
      )
    ).toBe(true);
  });

  it('preserves strict essential security validation for leaked NEXT_PUBLIC secrets', () => {
    const leaked = loadBackendEnvConfig({
      NODE_ENV: 'production',
      NEXT_PUBLIC_RESEND_WEBHOOK_SECRET: 'whsec_leaked_secret_value',
    });

    expect(leaked.valid).toBe(false);
    expect(leaked.essentialValid).toBe(false);
    expect(
      leaked.warnings.some(
        (w) => w.severity === 'critical' && w.scope === 'essential'
      )
    ).toBe(true);
  });

  it('preserves existing Firebase and Supabase configuration without requiring optional providers', () => {
    const report = loadBackendEnvConfig({
      NODE_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: 'https://example-project.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret-value',
      FIREBASE_CLIENT_EMAIL: 'firebase-adminsdk@maukaloop.iam.gserviceaccount.com',
      FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n',
    });

    expect(report.valid).toBe(true);
    expect(report.essentialValid).toBe(true);
    expect(report.config.firebase.projectId).toBe('maukaloop');
    expect(report.config.firebase.storageBucket).toBe('maukaloop.firebasestorage.app');
    expect(report.config.firebase.hasAdminServiceAccountCredentials).toBe(true);
    expect(report.config.storage.provider).toBe('firebase');
    expect(report.config.storage.s3KeysIgnoredForFirebase).toBe(true);
    expect(report.config.supabase.url).toBe('https://example-project.supabase.co');
    expect(report.config.supabase.anonKeyConfigured).toBe(true);
    expect(report.config.supabase.serviceRoleKeyConfigured).toBe(true);
    expect(report.config.email.status).toBe('not_configured');
    expect(report.config.webPush.status).toBe('not_configured');
  });

  it('never simulates a successful verification document upload when Firebase Storage is unavailable', async () => {
    const availability = getVerificationStorageAvailability({});
    expect(availability.available).toBe(false);
    expect(availability.provider).toBe('unconfigured');

    const authResult: TokenVerificationResult = {
      authenticated: true,
      status: 'verified',
      identity: {
        uid: 'org-owner-1',
        email: 'owner@org.edu',
        displayName: 'Org Owner',
        emailVerified: true,
        adminRole: 'student',
        adminRecordId: null,
        issuedAtSec: Math.floor(Date.now() / 1000),
        expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
      },
    };

    const memberships: OrganizationMemberRecord[] = [
      {
        id: 'org-test-1_org-owner-1',
        organizationId: 'org-test-1',
        uid: 'org-owner-1',
        email: 'owner@org.edu',
        displayName: 'Org Owner',
        role: 'organization_owner',
        status: 'active',
        joinedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        invitedByUid: 'org-owner-1',
      },
    ];

    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const uploadResult = await uploadVerificationDocumentWithFirebaseBucketSync({
      authResult,
      organizationId: 'org-test-1',
      verificationRequestId: 'vreq-1',
      memberships,
      originalFileName: 'registration.pdf',
      declaredMimeType: 'application/pdf',
      sizeBytes: pdfBytes.byteLength,
      contentBytes: pdfBytes,
      customEnv: {},
    });

    expect(uploadResult.ok).toBe(false);
    if (!uploadResult.ok) {
      expect(uploadResult.errorCode).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');
    }
  });

  it('disables external email and Web Push cleanly when unconfigured while preserving in-app notifications', async () => {
    const originalEnv = {
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    };

    delete process.env.RESEND_API_KEY;
    delete process.env.SENDGRID_API_KEY;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    try {
      const emailAdapter = new EmailNotificationAdapter({
        provider: 'unconfigured',
        fromEmail: 'notifications@maukaloop.in',
        fromName: 'EligibleIQ',
      });
      const pushAdapter = new WebPushNotificationAdapter({});
      const smsAdapter = new IndianDltSmsAdapter({ provider: 'unconfigured' });
      const whatsAppAdapter = new WhatsAppCloudApiAdapter({});

      expect(emailAdapter.getReadinessStatus().configured).toBe(false);
      expect(emailAdapter.getReadinessStatus().statusLabel).toBe('Not configured');
      expect(pushAdapter.getReadinessStatus().configured).toBe(false);
      expect(pushAdapter.getReadinessStatus().statusLabel).toBe('Not configured');

      const student: StudentConsentProfile = {
        studentUid: 'student-1',
        email: 'student@college.edu',
        isEmailVerified: true,
        isPhoneVerified: false,
        globalUnsubscribe: false,
        quietHours: { enabled: false, start: '22:00', end: '07:00' },
        channelConsents: {
          email_reminders: {
            channel: 'email',
            category: 'reminders',
            isOptedIn: true,
            consentSource: 'settings_panel',
            policyVersion: '2026.1',
          },
          push_reminders: {
            channel: 'push',
            category: 'reminders',
            isOptedIn: true,
            consentSource: 'settings_panel',
            policyVersion: '2026.1',
          },
        },
      };

      const basePayload: Omit<MultiChannelDispatchPayload, 'channel'> = {
        outboxId: 'out-1',
        recipientUid: 'student-1',
        recipientEmail: 'student@college.edu',
        category: 'deadline_reminder',
        priority: 'high',
        subject: 'Scholarship deadline in 48 hours',
        renderedBody: 'Review your checklist before submission closes.',
      };

      const inAppResult = await executeMultiChannelDispatch(
        { ...basePayload, channel: 'in_app' },
        student,
        { emailAdapter, smsAdapter, pushAdapter, whatsAppAdapter }
      );
      expect(inAppResult.status).toBe('delivered');

      const emailResult = await executeMultiChannelDispatch(
        { ...basePayload, channel: 'email' },
        student,
        { emailAdapter, smsAdapter, pushAdapter, whatsAppAdapter }
      );
      expect(emailResult.status).toBe('awaiting_credentials');
      expect(emailResult.provider).toBe('unconfigured');

      const pushResult = await executeMultiChannelDispatch(
        { ...basePayload, channel: 'push' },
        student,
        { emailAdapter, smsAdapter, pushAdapter, whatsAppAdapter }
      );
      expect(pushResult.status).toBe('awaiting_credentials');
      expect(pushResult.errorCode).toBe('WEB_PUSH_NOT_CONFIGURED');
      expect(pushResult.isRetryable).toBe(false);

      expect(isClientWebPushConfigured(undefined)).toBe(false);
      expect(isClientWebPushConfigured('YOUR_VAPID_PUBLIC_KEY')).toBe(false);
      expect(isClientWebPushConfigured('BEl62iUYgUivxIkv69yViEuiBIa')).toBe(true);

      const capabilities = getNotificationChannelCapabilities({
        webPushConfigured: false,
        emailConfigured: false,
      });
      expect(capabilities.find((c) => c.id === 'in_app')?.status).toBe('active');
      expect(capabilities.find((c) => c.id === 'browser_web')?.status).toBe(
        'not_configured'
      );
      expect(capabilities.find((c) => c.id === 'email')?.status).toBe(
        'not_configured'
      );

      const monitoring = computeSystemMonitoringReport({
        outboxItems: [],
        activePushSubscriptionsCount: 0,
      });
      expect(monitoring.emailProviderAvailability.configured).toBe(false);
      expect(monitoring.emailChannel.statusLabel).toBe('Not configured');
      expect(monitoring.webPushAvailability.configured).toBe(false);
      expect(monitoring.webPushChannel.statusLabel).toBe('Not configured');
    } finally {
      if (originalEnv.RESEND_API_KEY !== undefined) {
        process.env.RESEND_API_KEY = originalEnv.RESEND_API_KEY;
      }
      if (originalEnv.SENDGRID_API_KEY !== undefined) {
        process.env.SENDGRID_API_KEY = originalEnv.SENDGRID_API_KEY;
      }
      if (originalEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY !== undefined) {
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY =
          originalEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      }
      if (originalEnv.VAPID_PRIVATE_KEY !== undefined) {
        process.env.VAPID_PRIVATE_KEY = originalEnv.VAPID_PRIVATE_KEY;
      }
    }
  });

  it('reports truthful not_configured states on /api/v1/health and returns 503 on unconfigured webhooks', async () => {
    const saved = {
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      RESEND_WEBHOOK_SECRET: process.env.RESEND_WEBHOOK_SECRET,
      SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
      VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    };

    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_WEBHOOK_SECRET;
    delete process.env.SENDGRID_API_KEY;
    delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    try {
      const healthRes = await healthGet(
        new NextRequest('http://localhost:3000/api/v1/health')
      );
      expect(healthRes.status).toBe(200);
      const healthBody = await healthRes.json();
      expect(healthBody.data.essentialConfigurationValid).toBe(true);
      expect(healthBody.data.subsystems.inAppNotifications.status).toBe('up');
      expect(healthBody.data.subsystems.transactionalEmailOutbox.status).toBe(
        'not_configured'
      );
      expect(healthBody.data.subsystems.transactionalEmailOutbox.optional).toBe(true);
      expect(healthBody.data.subsystems.webPushNotifications.status).toBe(
        'not_configured'
      );
      expect(healthBody.data.subsystems.webPushNotifications.optional).toBe(true);

      const webhookRes = await webhookPost(
        new NextRequest('http://localhost:3000/api/v1/notifications/webhooks/resend', {
          method: 'POST',
          body: JSON.stringify({ type: 'email.delivered' }),
        }),
        { params: Promise.resolve({ provider: 'resend' }) }
      );
      expect(webhookRes.status).toBe(503);
      const webhookBody = await webhookRes.json();
      expect(webhookBody.error.code).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');
    } finally {
      if (saved.RESEND_API_KEY !== undefined) {
        process.env.RESEND_API_KEY = saved.RESEND_API_KEY;
      }
      if (saved.RESEND_WEBHOOK_SECRET !== undefined) {
        process.env.RESEND_WEBHOOK_SECRET = saved.RESEND_WEBHOOK_SECRET;
      }
      if (saved.SENDGRID_API_KEY !== undefined) {
        process.env.SENDGRID_API_KEY = saved.SENDGRID_API_KEY;
      }
      if (saved.NEXT_PUBLIC_VAPID_PUBLIC_KEY !== undefined) {
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = saved.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      }
      if (saved.VAPID_PRIVATE_KEY !== undefined) {
        process.env.VAPID_PRIVATE_KEY = saved.VAPID_PRIVATE_KEY;
      }
    }
  });
});
