/**
 * EligibleIQ — Credential-Free Production Runtime Smoke Tests
 *
 * Verifies core runtime entrypoints without requiring live Firebase Admin,
 * Supabase, Resend/SendGrid, or VAPID credentials:
 * - Homepage entrypoint, metadata/noindex route policies, error boundaries, and security headers
 * - Public health summary (/api/v1/health)
 * - Protected student, organization, notification, ingestion, worker, and admin APIs
 * - Dynamic sitemap (/sitemap.xml) and robots (/robots.txt) fail-closed & configured states
 * - Unavailable-provider fail-closed responses (account deletion, verification storage,
 *   legacy URL probing, and unconfigured auth/catalog providers)
 */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

import robots from '@/app/robots';
import sitemap, { filterIndexableOpportunities } from '@/app/sitemap';
import nextConfig from '@/next.config';

import { GET as getHealth } from '@/app/api/v1/health/route';
import {
  GET as getPublicOpportunities,
  POST as postPublicOpportunity,
} from '@/app/api/v1/opportunities/route';
import { GET as getPublicOpportunityById } from '@/app/api/v1/opportunities/[id]/route';
import {
  GET as getPublicOrganizations,
  POST as postOrganization,
} from '@/app/api/v1/organizations/route';
import { GET as getOrgWorkspace } from '@/app/api/v1/organizations/workspace/route';
import {
  DELETE as deleteOrgVerification,
  GET as getOrgVerification,
  POST as postOrgVerification,
} from '@/app/api/v1/organizations/[id]/verification/route';
import {
  GET as getUserMe,
  PATCH as patchUserMe,
} from '@/app/api/v1/users/me/route';
import { GET as getUserApplications } from '@/app/api/v1/users/me/applications/route';
import { GET as getUserExport } from '@/app/api/v1/users/me/export/route';
import { POST as postUserDelete } from '@/app/api/v1/users/me/delete/route';
import {
  GET as getNotifications,
  PATCH as patchNotifications,
  POST as postNotifications,
} from '@/app/api/v1/notifications/route';
import {
  GET as getAdminModeration,
  POST as postAdminModeration,
} from '@/app/api/v1/admin/moderation/route';
import { GET as getAdminOpportunities } from '@/app/api/v1/admin/opportunities/route';
import {
  GET as getAdminRoles,
  POST as postAdminRoles,
} from '@/app/api/v1/admin/roles/route';
import {
  GET as getAdminSources,
  POST as postAdminSources,
} from '@/app/api/v1/admin/sources/route';
import {
  GET as getAdminIngestion,
  POST as postAdminIngestion,
} from '@/app/api/v1/admin/ingestion/route';
import {
  GET as getAdminWorkers,
  POST as postAdminWorkers,
} from '@/app/api/v1/admin/workers/route';
import { POST as postLegacyCheckSourceUrl } from '@/app/api/admin/check-source-url/route';
import { POST as postLegacyIngestionCheck } from '@/app/api/ingestion/check/route';
import { POST as postAuthOtpSend } from '@/app/api/v1/auth/otp/send/route';
import {
  GET as getGoogleOAuth,
  POST as postGoogleOAuth,
} from '@/app/api/v1/auth/google/route';

import {
  invalidateAllPublicCaches,
  resetRateLimitStore,
} from '@/lib/backend';
import { setFirebaseAdminOverridesForTesting } from '@/lib/backend/firebase-admin';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const ENV_KEYS_UNDER_TEST = [
  'APP_URL',
  'NEXT_PUBLIC_APP_URL',
  'FIREBASE_SERVICE_ACCOUNT_KEY',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_DB_URL',
  'CRON_WORKER_SECRET',
  'RESEND_API_KEY',
  'SENDGRID_API_KEY',
  'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
] as const;

let savedEnv: Record<string, string | undefined> = {};

function clearProviderCredentialsForSmokeTest(): void {
  for (const key of ENV_KEYS_UNDER_TEST) {
    delete process.env[key];
  }
}

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS_UNDER_TEST) {
    savedEnv[key] = process.env[key];
  }
  clearProviderCredentialsForSmokeTest();
  setFirebaseAdminOverridesForTesting({ auth: null, firestore: null });
  invalidateAllPublicCaches();
  resetRateLimitStore();
});

afterEach(() => {
  setFirebaseAdminOverridesForTesting(null);
  invalidateAllPublicCaches();
  resetRateLimitStore();
  for (const key of ENV_KEYS_UNDER_TEST) {
    const prev = savedEnv[key];
    if (prev === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = prev;
    }
  }
});

describe('Credential-free production runtime smoke suite', () => {
  test('1. Homepage shell, error boundaries, private noindex policies, and security headers are configured truthfully', async () => {
    const rootDir = process.cwd();
    const homeSource = fs.readFileSync(path.join(rootDir, 'app/page.tsx'), 'utf8');
    expect(homeSource).toContain('OpportunityRadarApp');

    const layoutSource = fs.readFileSync(path.join(rootDir, 'app/layout.tsx'), 'utf8');
    expect(layoutSource).toContain('EligibleIQ');
    expect(layoutSource).not.toContain('MaukaLoop');
    expect(layoutSource).toContain('index: Boolean(siteOrigin)');

    for (const boundary of ['app/error.tsx', 'app/global-error.tsx', 'app/not-found.tsx']) {
      expect(fs.existsSync(path.join(rootDir, boundary))).toBe(true);
    }

    const privateRouteFiles = [
      'app/admin/page.tsx',
      'app/admin/[...slug]/page.tsx',
      'app/organization/page.tsx',
      'app/organization/[...slug]/page.tsx',
      'app/organizations/register/page.tsx',
      'app/organizations/onboarding/page.tsx',
      'app/settings/page.tsx',
    ];
    for (const relPath of privateRouteFiles) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      expect(content).toContain('index: false');
      expect(content).toContain('follow: false');
    }

    const headerRules = await nextConfig.headers?.();
    expect(Array.isArray(headerRules)).toBe(true);
    const sources = new Set((headerRules || []).map((rule) => rule.source));
    expect(sources.has('/:path*')).toBe(true);
    expect(sources.has('/api/v1/auth/:path*')).toBe(true);
    expect(sources.has('/api/v1/users/:path*')).toBe(true);
    expect(sources.has('/api/v1/admin/:path*')).toBe(true);
    expect(sources.has('/admin/:path*')).toBe(true);
    expect(sources.has('/organization/:path*')).toBe(true);
    expect(sources.has('/settings/:path*')).toBe(true);
  });

  test('2. Health endpoint reports honest runtime liveness and unconfigured/unverified subsystem status', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/health');
    const res = await getHealth(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.liveness).toBe('up');
    expect(body.data.status).toBe('not_verified');
    expect(body.data.readiness).toBe('not_verified');
    expect(body.data.subsystems.applicationRuntime.status).toBe('up');
    expect(body.data.subsystems.inAppNotifications.status).toBe('up');
    expect(body.data.subsystems.firestoreAndSecurityRules.status).toBe(
      'not_verified'
    );
    expect(body.data.subsystems.supabasePostgresDatabase.status).toBe(
      'not_configured'
    );
    expect(body.data.subsystems.supabasePostgresDatabase.migrationsCount).toBe(26);
    expect(body.data.subsystems.supabasePostgresDatabase.tableCount).toBe(68);
    expect(body.data.subsystems.authenticationAndRbac.status).toBe(
      'not_configured'
    );
    expect(body.data.subsystems.scheduledFreshnessWorkers.status).toBe(
      'not_configured'
    );
    expect(body.data.subsystems.privateVerificationStorage.status).toBe(
      'not_configured'
    );
    expect(body.data.subsystems.transactionalEmailOutbox.status).toBe(
      'not_configured'
    );
    expect(body.data.subsystems.webPushNotifications.status).toBe(
      'not_configured'
    );
  });

  test('3. Protected student, organization, notification, ingestion, worker, and admin APIs fail closed without credentials', async () => {
    const protectedRequests: Array<() => Promise<Response>> = [
      () => getUserMe(new NextRequest('http://localhost:3000/api/v1/users/me')),
      () =>
        patchUserMe(
          new NextRequest('http://localhost:3000/api/v1/users/me', {
            method: 'PATCH',
            body: JSON.stringify({ displayName: 'Test' }),
          })
        ),
      () =>
        getUserApplications(
          new NextRequest('http://localhost:3000/api/v1/users/me/applications')
        ),
      () =>
        getUserExport(
          new NextRequest('http://localhost:3000/api/v1/users/me/export')
        ),
      () =>
        postUserDelete(
          new NextRequest('http://localhost:3000/api/v1/users/me/delete', {
            method: 'POST',
            body: JSON.stringify({ confirmationText: 'DELETE MY ACCOUNT' }),
          })
        ),
      () =>
        postPublicOpportunity(
          new NextRequest('http://localhost:3000/api/v1/opportunities', {
            method: 'POST',
            body: JSON.stringify({ title: 'Unauthorized Submission' }),
          })
        ),
      () =>
        getOrgWorkspace(
          new NextRequest(
            'http://localhost:3000/api/v1/organizations/workspace'
          )
        ),
      () =>
        postOrganization(
          new NextRequest('http://localhost:3000/api/v1/organizations', {
            method: 'POST',
            body: JSON.stringify({ displayName: 'Unauthorized Org' }),
          })
        ),
      () =>
        getOrgVerification(
          new NextRequest(
            'http://localhost:3000/api/v1/organizations/org-smoke/verification'
          ),
          { params: Promise.resolve({ id: 'org-smoke' }) }
        ),
      () =>
        postOrgVerification(
          new NextRequest(
            'http://localhost:3000/api/v1/organizations/org-smoke/verification',
            {
              method: 'POST',
              body: JSON.stringify({}),
            }
          ),
          { params: Promise.resolve({ id: 'org-smoke' }) }
        ),
      () =>
        deleteOrgVerification(
          new NextRequest(
            'http://localhost:3000/api/v1/organizations/org-smoke/verification',
            { method: 'DELETE' }
          ),
          { params: Promise.resolve({ id: 'org-smoke' }) }
        ),
      () =>
        getNotifications(
          new NextRequest('http://localhost:3000/api/v1/notifications')
        ),
      () =>
        patchNotifications(
          new NextRequest('http://localhost:3000/api/v1/notifications', {
            method: 'PATCH',
            body: JSON.stringify({ action: 'mark_all_read' }),
          })
        ),
      () =>
        postNotifications(
          new NextRequest('http://localhost:3000/api/v1/notifications', {
            method: 'POST',
            body: JSON.stringify({ subject: 'Spoofed Alert' }),
          })
        ),
      () =>
        getAdminModeration(
          new NextRequest('http://localhost:3000/api/v1/admin/moderation')
        ),
      () =>
        postAdminModeration(
          new NextRequest('http://localhost:3000/api/v1/admin/moderation', {
            method: 'POST',
            body: JSON.stringify({ action: 'invalidate_public_caches' }),
          })
        ),
      () =>
        getAdminOpportunities(
          new NextRequest('http://localhost:3000/api/v1/admin/opportunities')
        ),
      () =>
        getAdminRoles(
          new NextRequest('http://localhost:3000/api/v1/admin/roles?self=1')
        ),
      () =>
        postAdminRoles(
          new NextRequest('http://localhost:3000/api/v1/admin/roles', {
            method: 'POST',
            body: JSON.stringify({
              targetUid: 'attacker',
              targetEmail: 'attacker@example.com',
              newRole: 'super_admin',
            }),
          })
        ),
      () =>
        getAdminSources(
          new NextRequest('http://localhost:3000/api/v1/admin/sources')
        ),
      () =>
        postAdminSources(
          new NextRequest('http://localhost:3000/api/v1/admin/sources', {
            method: 'POST',
            body: JSON.stringify({ action: 'register_source' }),
          })
        ),
      () =>
        getAdminIngestion(
          new NextRequest('http://localhost:3000/api/v1/admin/ingestion')
        ),
      () =>
        postAdminIngestion(
          new NextRequest('http://localhost:3000/api/v1/admin/ingestion', {
            method: 'POST',
            body: JSON.stringify({ action: 'run_durable_ingestion_batch' }),
          })
        ),
      () =>
        getAdminWorkers(
          new NextRequest('http://localhost:3000/api/v1/admin/workers')
        ),
      () =>
        postAdminWorkers(
          new NextRequest('http://localhost:3000/api/v1/admin/workers', {
            method: 'POST',
            headers: {
              'x-cron-worker-secret': 'spoofed-cron-secret',
            },
            body: JSON.stringify({
              jobName: 'opportunity_freshness_evaluation',
            }),
          })
        ),
    ];

    for (const runReq of protectedRequests) {
      const res = await runReq();
      expect([401, 403]).toContain(res.status);
      const body = await res.json();
      expect(body.success).toBe(false);
    }
  });

  test('4. robots.txt and sitemap.xml fail closed without public origin and exclude private/closed routes when configured', async () => {
    const closedRobots = robots();
    expect(closedRobots.rules).toEqual({ userAgent: '*', disallow: '/' });
    expect(closedRobots.sitemap).toBeUndefined();

    const emptySitemap = await sitemap();
    expect(emptySitemap).toEqual([]);

    process.env.APP_URL = 'https://eligibleiq.in';
    const openRobots = robots();
    expect(openRobots.sitemap).toBe('https://eligibleiq.in/sitemap.xml');
    expect(openRobots.rules).toEqual({
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin',
        '/organization/',
        '/organization$',
        '/settings',
        '/api/',
        '/auth/',
        '/organizations/register',
        '/organizations/onboarding',
      ],
    });

    const configuredSitemap = await sitemap();
    expect(configuredSitemap.map((entry) => entry.url)).toEqual([
      'https://eligibleiq.in/',
      'https://eligibleiq.in/organizations',
    ]);

    const sampleOpportunities: OpportunityRecord[] = [
      {
        id: 'opp-open-verified',
        slug: 'open-verified-fellowship',
        title: 'Open Verified Fellowship',
        organization: 'Verified Institute',
        category: 'Fellowships',
        subCategory: 'Research',
        summary: 'Verified fellowship.',
        description: 'Open verified listing.',
        workMode: 'Remote',
        location: 'Pan-India',
        compensation: 'INR 40,000/month',
        compensationType: 'Stipend',
        deadline: '2029-12-31',
        deadlineType: 'fixed',
        eligibleStages: ['Undergraduate'],
        eligibleDegrees: ['Any Degree'],
        eligibleBatches: ['2026', '2027'],
        maxExperienceMonths: 12,
        requiredSkills: ['Research'],
        officialUrl: 'https://verified.example.edu/fellowship',
        sourceType: 'official',
        sourceName: 'Verified Institute',
        status: 'published',
        verificationStatus: 'officially_verified',
        isDemoData: false,
      },
      {
        id: 'opp-expired',
        slug: 'expired-fellowship',
        title: 'Expired Fellowship',
        organization: 'Verified Institute',
        category: 'Fellowships',
        subCategory: 'Research',
        summary: 'Expired fellowship.',
        description: 'Closed listing.',
        workMode: 'Remote',
        location: 'Pan-India',
        compensation: 'INR 40,000/month',
        compensationType: 'Stipend',
        deadline: '2020-01-15',
        deadlineType: 'fixed',
        eligibleStages: ['Undergraduate'],
        eligibleDegrees: ['Any Degree'],
        eligibleBatches: ['2026'],
        maxExperienceMonths: 12,
        requiredSkills: ['Research'],
        officialUrl: 'https://verified.example.edu/expired',
        sourceType: 'official',
        sourceName: 'Verified Institute',
        status: 'published',
        verificationStatus: 'officially_verified',
        isDemoData: false,
      },
      {
        id: 'opp-draft',
        slug: 'draft-fellowship',
        title: 'Draft Fellowship',
        organization: 'Verified Institute',
        category: 'Fellowships',
        subCategory: 'Research',
        summary: 'Draft fellowship.',
        description: 'Unpublished listing.',
        workMode: 'Remote',
        location: 'Pan-India',
        compensation: 'INR 40,000/month',
        compensationType: 'Stipend',
        deadline: '2029-12-31',
        deadlineType: 'fixed',
        eligibleStages: ['Undergraduate'],
        eligibleDegrees: ['Any Degree'],
        eligibleBatches: ['2026'],
        maxExperienceMonths: 12,
        requiredSkills: ['Research'],
        officialUrl: 'https://verified.example.edu/draft',
        sourceType: 'official',
        sourceName: 'Verified Institute',
        status: 'draft',
        verificationStatus: 'officially_verified',
        isDemoData: false,
      },
    ];

    const indexable = filterIndexableOpportunities(sampleOpportunities);
    expect(indexable.map((o) => o.id)).toEqual(['opp-open-verified']);
  });

  test('5. Unconfigured providers and disabled safety gates fail closed without synthetic fallbacks', async () => {
    const oppRes = await getPublicOpportunities(
      new NextRequest('http://localhost:3000/api/v1/opportunities')
    );
    expect(oppRes.status).toBe(503);
    const oppBody = await oppRes.json();
    expect(oppBody.success).toBe(false);

    const invalidIdRes = await getPublicOpportunityById(
      new NextRequest('http://localhost:3000/api/v1/opportunities/invalid!id'),
      { params: Promise.resolve({ id: 'invalid!id' }) }
    );
    expect(invalidIdRes.status).toBe(400);

    const orgsRes = await getPublicOrganizations(
      new NextRequest('http://localhost:3000/api/v1/organizations')
    );
    expect(orgsRes.status).toBe(503);
    const orgsBody = await orgsRes.json();
    expect(orgsBody.success).toBe(false);
    expect(orgsBody.error.code).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');

    const otpRes = await postAuthOtpSend(
      new NextRequest('http://localhost:3000/api/v1/auth/otp/send', {
        method: 'POST',
        body: JSON.stringify({ email: 'student@college.edu' }),
      })
    );
    expect(otpRes.status).toBe(503);
    const otpBody = await otpRes.json();
    expect(otpBody.success).toBe(false);
    expect(otpBody.code).toBe('AUTH_PROVIDER_AWAITING_CREDENTIALS');

    const googlePostRes = await postGoogleOAuth(
      new NextRequest('http://localhost:3000/api/v1/auth/google', {
        method: 'POST',
        body: JSON.stringify({ returnTo: '/' }),
      })
    );
    expect(googlePostRes.status).toBe(503);
    const googlePostBody = await googlePostRes.json();
    expect(googlePostBody.success).toBe(false);

    const googleGetRes = await getGoogleOAuth(
      new NextRequest('http://localhost:3000/api/v1/auth/google?next=/')
    );
    expect(googleGetRes.status).toBe(503);

    const legacySourceRes = await postLegacyCheckSourceUrl();
    expect(legacySourceRes.status).toBe(503);
    const legacySourceBody = await legacySourceRes.json();
    expect(legacySourceBody.ok).toBe(false);

    const legacyIngestionRes = await postLegacyIngestionCheck();
    expect(legacyIngestionRes.status).toBe(503);
    const legacyIngestionBody = await legacyIngestionRes.json();
    expect(legacyIngestionBody.ok).toBe(false);
  });

  test('6. Optional live runtime HTTP smoke probe succeeds when RUNTIME_SMOKE_BASE_URL is explicitly supplied', async () => {
    const baseUrl = process.env.RUNTIME_SMOKE_BASE_URL?.trim();
    if (!baseUrl) {
      expect(baseUrl).toBeUndefined();
      return;
    }

    const homeRes = await fetch(`${baseUrl}/`);
    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    const robotsRes = await fetch(`${baseUrl}/robots.txt`);
    const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`);
    const protectedRes = await fetch(`${baseUrl}/api/v1/users/me`);
    const disabledRes = await fetch(`${baseUrl}/api/admin/check-source-url`, {
      method: 'POST',
    });

    expect(homeRes.status).toBe(200);
    expect(healthRes.status).toBe(200);
    expect(robotsRes.status).toBe(200);
    expect(sitemapRes.status).toBe(200);
    expect(protectedRes.status).toBe(401);
    expect(disabledRes.status).toBe(503);
  }, { timeout: 25000 });
});
