import { beforeEach, describe, expect, it } from 'bun:test';
import {
  analyticsEngine,
  computeProductAndBusinessMetrics,
  computeIngestionHealthReport,
  computeSystemMonitoringReport,
  generateEphemeralSessionHash,
  sanitizeAnalyticsProperties,
  AnalyticsEventRecord,
} from '@/lib/analytics/analytics-engine';
import {
  evaluateStudentChannelAuthorization,
  executeMultiChannelDispatch,
  StudentConsentProfile,
  EmailNotificationAdapter,
  WebPushNotificationAdapter,
} from '@/lib/notifications/notification-delivery-engine';
import { NOTIFICATION_CHANNEL_CAPABILITIES } from '@/lib/settings/settings-engine';
import { SourceRegistryRecord } from '@/lib/ingestion/source-registry';
import { SourceSyncJobRecord, IngestionReviewQueueItem } from '@/lib/ingestion/ingestion-pipeline';

describe('Prompt 29 — Analytics, Monitoring & Product Metrics', () => {
  beforeEach(() => {
    analyticsEngine.clearBuffer();
  });

  // ==========================================================================
  // 1. DECOMMISSION SMS & WHATSAPP
  // ==========================================================================
  it('1. Strictly decommissions SMS and WhatsApp from active application channels and dispatch', async () => {
    // A. Settings UI capabilities list only exposes low-cost supported channels
    const activeChannelIds = NOTIFICATION_CHANNEL_CAPABILITIES.map((c) => c.id);
    expect(activeChannelIds).toContain('in_app');
    expect(activeChannelIds).toContain('browser_web');
    expect(activeChannelIds).toContain('email');
    expect(activeChannelIds).not.toContain('sms');
    expect(activeChannelIds).not.toContain('whatsapp');

    // B. Authorization engine rejects SMS and WhatsApp requests
    const student: StudentConsentProfile = {
      studentUid: 'student_123',
      email: 'student@maukaloop.in',
      phone: '+919876543210',
      isEmailVerified: true,
      isPhoneVerified: true,
      globalUnsubscribe: false,
      quietHours: { enabled: false, start: '22:00', end: '07:00' },
      channelConsents: {},
    };

    const smsAuth = evaluateStudentChannelAuthorization({
      student,
      channel: 'sms' as any,
      category: 'deadline_reminder',
      priority: 'high',
    });
    expect(smsAuth.allowed).toBe(false);
    expect(smsAuth.suppressReason).toContain('decommissioned under the low-cost infrastructure policy');

    const waAuth = evaluateStudentChannelAuthorization({
      student,
      channel: 'whatsapp' as any,
      category: 'deadline_reminder',
      priority: 'high',
    });
    expect(waAuth.allowed).toBe(false);
    expect(waAuth.suppressReason).toContain('decommissioned under the low-cost infrastructure policy');

    // C. Dispatch pipeline returns permanently_failed with CHANNEL_DECOMMISSIONED
    const emailAdapter = new EmailNotificationAdapter({
      provider: 'unconfigured',
      fromEmail: 'notifications@maukaloop.in',
      fromName: 'MaukaLoop',
    });
    const pushAdapter = new WebPushNotificationAdapter({});

    const dispatchResult = await executeMultiChannelDispatch(
      {
        outboxId: 'out_sms_99',
        recipientUid: 'student_123',
        recipientPhone: '+919876543210',
        channel: 'sms' as any,
        category: 'deadline_reminder',
        priority: 'high',
        subject: 'Deadline',
        renderedBody: 'Applications close tomorrow.',
      },
      student,
      { emailAdapter, pushAdapter }
    );

    expect(dispatchResult.status).toBe('suppressed');
    expect(dispatchResult.errorMessage).toContain('decommissioned');
  });

  // ==========================================================================
  // 2. PRIVACY SANITIZATION & ANONYMOUS GUEST TRACKING
  // ==========================================================================
  it('2. Strictly strips forbidden PII and obfuscates search queries to prevent student tracking', () => {
    const dirtyProperties = {
      email: 'ananya.verma@iitb.ac.in',
      phone: '+919876543210',
      password: 'SuperSecretPassword123!',
      token: 'jwt_token_abc',
      cgpa: 9.4,
      percentage: 89.5,
      income: 'Below 5 LPA',
      notes: 'Applying for DRDO internship',
      category: 'Internships',
      workMode: 'Remote',
      query: 'Google Summer of Code 2027',
      resultsCount: 8,
    };

    const sanitized = sanitizeAnalyticsProperties(dirtyProperties);

    // Forbidden PII & Academic secrets must be removed
    expect(sanitized.email).toBeUndefined();
    expect(sanitized.phone).toBeUndefined();
    expect(sanitized.password).toBeUndefined();
    expect(sanitized.token).toBeUndefined();
    expect(sanitized.cgpa).toBeUndefined();
    expect(sanitized.percentage).toBeUndefined();
    expect(sanitized.income).toBeUndefined();
    expect(sanitized.notes).toBeUndefined();

    // Raw search string must be converted to query length & boolean presence (no identity linking)
    expect(sanitized.query).toBeUndefined();
    expect(sanitized.queryLength).toBe(26);
    expect(sanitized.hasQuery).toBe(true);

    // Permitted operational metadata must be preserved
    expect(sanitized.category).toBe('Internships');
    expect(sanitized.workMode).toBe('Remote');
    expect(sanitized.resultsCount).toBe(8);

    // Ephemeral session hash rotates without device fingerprinting
    const hash1 = generateEphemeralSessionHash('session_abc');
    const hash2 = generateEphemeralSessionHash('session_abc');
    const hash3 = generateEphemeralSessionHash('session_xyz');
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hash3);
    expect(hash1.length).toBe(16);
  });

  // ==========================================================================
  // 3. FIRST-PARTY EVENT TRACKING & CONSENT ENFORCEMENT
  // ==========================================================================
  it('3. Ingests first-party events cleanly and respects Prompt 28 non-essential analytics opt-out', () => {
    // Standard tracking
    const event = analyticsEngine.trackEvent({
      eventName: 'opportunity_viewed',
      actorType: 'student',
      actorUid: 'usr_student_1',
      entityType: 'opportunity',
      entityId: 'opp_isro_2026',
      properties: { category: 'Research', workMode: 'On-site' },
    });

    expect(event).not.toBeNull();
    expect(event?.eventName).toBe('opportunity_viewed');
    expect(event?.actorType).toBe('student');
    expect(event?.actorUid).toBe('usr_student_1');
    expect(event?.entityId).toBe('opp_isro_2026');

    // Opted-out tracking (Prompt 28 user privacy choice)
    const blockedEvent = analyticsEngine.trackEvent({
      eventName: 'opportunity_search',
      actorType: 'student',
      actorUid: 'usr_student_1',
      allowNonEssentialAnalytics: false,
      properties: { resultsCount: 0 },
    });
    expect(blockedEvent).toBeNull();
  });

  // ==========================================================================
  // 4. PRODUCT & BUSINESS METRICS & CONVERSION FUNNEL
  // ==========================================================================
  it('4. Computes product metrics, conversion funnel, and zero-result search rate accurately', () => {
    const nowMs = Date.now();
    const mockEvents: AnalyticsEventRecord[] = [
      // Discovery views
      {
        id: 'e1',
        eventName: 'opportunity_viewed',
        actorType: 'guest',
        actorUid: null,
        sessionHash: 'guest_hash_1',
        properties: { category: 'Internships', workMode: 'Remote' },
        isAnonymous: true,
        createdAt: new Date(nowMs - 3600000).toISOString(),
      },
      {
        id: 'e2',
        eventName: 'opportunity_viewed',
        actorType: 'student',
        actorUid: 'stu_1',
        sessionHash: 'stu_hash_1',
        properties: { category: 'Internships', workMode: 'Remote' },
        isAnonymous: false,
        createdAt: new Date(nowMs - 3600000).toISOString(),
      },
      // Saves
      {
        id: 'e3',
        eventName: 'opportunity_saved',
        actorType: 'student',
        actorUid: 'stu_1',
        sessionHash: 'stu_hash_1',
        properties: {},
        isAnonymous: false,
        createdAt: new Date(nowMs - 1800000).toISOString(),
      },
      // Application started
      {
        id: 'e4',
        eventName: 'application_started',
        actorType: 'student',
        actorUid: 'stu_1',
        sessionHash: 'stu_hash_1',
        properties: {},
        isAnonymous: false,
        createdAt: new Date(nowMs - 900000).toISOString(),
      },
      // Searches (1 success, 1 zero-result)
      {
        id: 'e5',
        eventName: 'opportunity_search',
        actorType: 'guest',
        actorUid: null,
        sessionHash: 'guest_hash_2',
        properties: { resultsCount: 5, category: 'Internships' },
        isAnonymous: true,
        createdAt: new Date(nowMs - 100000).toISOString(),
      },
      {
        id: 'e6',
        eventName: 'opportunity_search',
        actorType: 'guest',
        actorUid: null,
        sessionHash: 'guest_hash_2',
        properties: { resultsCount: 0, category: 'Quantum' },
        isAnonymous: true,
        createdAt: new Date(nowMs - 50000).toISOString(),
      },
    ];

    const report = computeProductAndBusinessMetrics({
      events: mockEvents,
      timeRange: '7d',
      totalRegisteredStudentsCount: 25,
      nowMs,
    });

    // User metrics
    expect(report.userMetrics.totalRegisteredStudents).toBe(25);
    expect(report.userMetrics.activeUniqueUsers).toBe(3); // guest_hash_1, stu_1, guest_hash_2

    // Funnel
    expect(report.funnelMetrics.viewsCount).toBe(2);
    expect(report.funnelMetrics.savesCount).toBe(1);
    expect(report.funnelMetrics.applicationsStartedCount).toBe(1);
    expect(report.funnelMetrics.viewToSaveConversionRatePercent).toBe(50); // 1 save / 2 views = 50%
    expect(report.funnelMetrics.saveToApplyConversionRatePercent).toBe(100); // 1 apply / 1 save = 100%

    // Search metrics
    expect(report.discoveryMetrics.totalSearchesPerformed).toBe(2);
    expect(report.discoveryMetrics.zeroResultSearchesCount).toBe(1);
    expect(report.discoveryMetrics.zeroResultSearchRatePercent).toBe(50); // 1 zero-result / 2 searches = 50%
  });

  // ==========================================================================
  // 5. K-ANONYMITY (k >= 5) PRIVACY ENFORCEMENT
  // ==========================================================================
  it('5. Strictly suppresses cohorts below k-anonymity threshold (k >= 5) to protect student privacy', () => {
    const nowMs = Date.now();
    const mockEvents: AnalyticsEventRecord[] = [];

    // Create 6 events with category 'Internships' (meets k >= 5)
    for (let i = 0; i < 6; i++) {
      mockEvents.push({
        id: `e_intern_${i}`,
        eventName: 'opportunity_viewed',
        actorType: 'student',
        actorUid: `stu_${i}`,
        sessionHash: `h_${i}`,
        properties: { category: 'Internships', location: 'Bengaluru' },
        isAnonymous: false,
        createdAt: new Date(nowMs).toISOString(),
      });
    }

    // Create only 2 events with category 'Nuclear Research' (fails k < 5)
    for (let i = 0; i < 2; i++) {
      mockEvents.push({
        id: `e_rare_${i}`,
        eventName: 'opportunity_viewed',
        actorType: 'student',
        actorUid: `stu_rare_${i}`,
        sessionHash: `h_rare_${i}`,
        properties: { category: 'Nuclear Research', location: 'Kalpakkam' },
        isAnonymous: false,
        createdAt: new Date(nowMs).toISOString(),
      });
    }

    const report = computeProductAndBusinessMetrics({
      events: mockEvents,
      timeRange: '30d',
      nowMs,
    });

    const categoryNames = report.cohortDistributions.popularCategories.map((c) => c.name);
    expect(categoryNames).toContain('Internships');
    expect(categoryNames).not.toContain('Nuclear Research'); // Suppressed by k-anonymity!

    const locationNames = report.cohortDistributions.popularLocations.map((l) => l.name);
    expect(locationNames).toContain('Bengaluru');
    expect(locationNames).not.toContain('Kalpakkam'); // Suppressed by k-anonymity!
  });

  // ==========================================================================
  // 6. INGESTION & SOURCE OPERATIONAL HEALTH MONITORING
  // ==========================================================================
  it('6. Computes operational source health, job failure rate, and error categorization without simulated data', () => {
    const mockSources: SourceRegistryRecord[] = [
      {
        id: 'src_isro',
        name: 'ISRO Official Portal',
        sourceName: 'ISRO Official Portal',
        sourceCategory: 'official_government_ministry',
        ingestionMethod: 'rss_atom_feed',
        officialWebsiteUrl: 'https://isro.gov.in',
        sourceEndpointUrl: 'https://isro.gov.in/feed',
        opportunityCategoriesSupported: ['Internships'],
        lifecycleState: 'active',
        permissionStatus: 'public_rss_feed',
        permissionBasis: 'Public RSS feed',
        robotsTxtStatus: 'not_applicable',
        evidenceUrls: ['https://isro.gov.in/feed'],
        createdAtIso: '2026-01-01T00:00:00Z',
        updatedAtIso: '2026-01-01T00:00:00Z',
      },
      {
        id: 'src_drdo',
        name: 'DRDO RAC',
        sourceName: 'DRDO RAC',
        sourceCategory: 'official_government_ministry',
        ingestionMethod: 'permitted_public_web_crawler',
        officialWebsiteUrl: 'https://rac.gov.in',
        sourceEndpointUrl: 'https://rac.gov.in',
        opportunityCategoriesSupported: ['Fellowships'],
        lifecycleState: 'degraded',
        permissionStatus: 'public_official_application_page',
        permissionBasis: 'Official application page',
        robotsTxtStatus: 'permitted',
        evidenceUrls: ['https://rac.gov.in'],
        createdAtIso: '2026-01-01T00:00:00Z',
        updatedAtIso: '2026-01-01T00:00:00Z',
      },
    ];

    const mockJobs: SourceSyncJobRecord[] = [
      {
        id: 'job_1',
        sourceId: 'src_isro',
        startedAt: '2026-11-06T10:00:00Z',
        completedAt: '2026-11-06T10:00:05Z',
        status: 'completed',
        recordsDiscovered: 12,
        recordsNormalized: 10,
        recordsDeduplicated: 8,
        recordsSentToReviewQueue: 4,
        durationMs: 5000,
        errors: [],
      },
      {
        id: 'job_2',
        sourceId: 'src_drdo',
        startedAt: '2026-11-06T10:05:00Z',
        completedAt: '2026-11-06T10:05:08Z',
        status: 'failed',
        recordsDiscovered: 0,
        recordsNormalized: 0,
        recordsDeduplicated: 0,
        recordsSentToReviewQueue: 0,
        durationMs: 8000,
        errorMessage: 'HTTP 403 Forbidden: Endpoint blocked crawler user-agent',
        errors: ['HTTP 403 Forbidden'],
      },
    ];

    const mockQueue: IngestionReviewQueueItem[] = [];

    const health = computeIngestionHealthReport({
      sources: mockSources,
      syncJobs: mockJobs,
      reviewQueue: mockQueue,
      staleOpportunitiesCount: 2,
    });

    expect(health.activeSourcesCount).toBe(1);
    expect(health.degradedSourcesCount).toBe(1);
    expect(health.totalSyncJobsCount).toBe(2);
    expect(health.successfulSyncJobsCount).toBe(1);
    expect(health.failedSyncJobsCount).toBe(1);
    expect(health.jobFailureRatePercent).toBe(50);
    expect(health.averageJobDurationMs).toBe(6500);
    expect(health.totalDiscovered).toBe(12);
    expect(health.totalNormalized).toBe(10);
    expect(health.totalDeduplicated).toBe(8);
    expect(health.totalQueuedForReview).toBe(4);
    expect(health.staleOpportunitiesCount).toBe(2);
    expect(health.errorCategories.http_error).toBe(1);
  });

  // ==========================================================================
  // 7. NOTIFICATION & SYSTEM OPERATIONAL MONITORING
  // ==========================================================================
  it('7. Strictly monitors low-cost channels (in_app, email, push) and confirms SMS & WhatsApp decommissioning', () => {
    const monitoring = computeSystemMonitoringReport({
      outboxItems: [
        { channel: 'in_app', status: 'delivered', attempts_count: 1 },
        { channel: 'email', status: 'queued', attempts_count: 0 },
        { channel: 'push', status: 'delivered', attempts_count: 1 },
      ],
      activePushSubscriptionsCount: 12,
    });

    // Supported channels
    expect(monitoring.inAppChannel.isDecommissioned).toBe(false);
    expect(monitoring.emailChannel.isDecommissioned).toBe(false);
    expect(monitoring.webPushChannel.isDecommissioned).toBe(false);
    expect(monitoring.webPushAvailability.activeSubscriptionsCount).toBe(12);

    // Decommissioned channels
    expect(monitoring.smsChannel.isDecommissioned).toBe(true);
    expect(monitoring.smsChannel.dispatchedCount).toBe(0);
    expect(monitoring.smsChannel.decommissionNotice).toContain('decommissioned under the low-cost infrastructure policy');

    expect(monitoring.whatsAppChannel.isDecommissioned).toBe(true);
    expect(monitoring.whatsAppChannel.dispatchedCount).toBe(0);
    expect(monitoring.whatsAppChannel.decommissionNotice).toContain('decommissioned under the low-cost infrastructure policy');

    // Database & workers
    expect(monitoring.databaseStatus).toBe('connected');
    expect(monitoring.migrationsAppliedCount).toBe(19);
    expect(monitoring.scheduledWorkers.length).toBe(3);
  });
});
