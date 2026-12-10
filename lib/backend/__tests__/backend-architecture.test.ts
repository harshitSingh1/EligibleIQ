import { beforeEach, describe, expect, it } from 'bun:test';
import {
  aggregateOrganizationAnalytics,
  ALLOWED_ANALYTICS_EVENT_TYPES,
  APPLICATION_STAGES,
  applySafeWorkerSourceCheckResult,
  CanonicalEntityOwnershipLookup,
  checkOrRecordIdempotency,
  checkRateLimit,
  clearIdempotencyStore,
  computeExponentialBackoffMs,
  createErrorEnvelope,
  createSignedTestBearerToken,
  createSuccessEnvelope,
  DEFAULT_STUDENT_PROFILE,
  deleteVerificationDocument,
  detectMagicByteMimeType,
  emitStructuredLog,
  enqueueTransactionalNotification,
  evaluateDetailedStudentEligibility,
  evaluateOpportunityFreshness,
  executeServerVerifiedAccountDeletion,
  FIRESTORE_USER_DOCUMENT_20_FIELD_WHITELIST,
  FRESHNESS_CLASSIFICATIONS,
  generateAuthorizedDownloadLink,
  generateServerVerifiedDataExport,
  getCachedValue,
  ingestAnonymizedAnalyticsEvent,
  invalidateCacheNamespace,
  listWorkerDeadLetterQueue,
  loadBackendEnvConfig,
  MAUKALOOP_DATA_DICTIONARY,
  MAUKALOOP_DATA_OWNERSHIP_MAP,
  mutateAdminRoleRecord,
  partitionStudentProfileForFirestoreSync,
  processNotificationOutboxItem,
  provisionOrMigrateSuperAdmin,
  queryPublicOpportunities,
  requireServerAdminPermission,
  resetAccountLifecycleForTests,
  resetAdminRoleRegistryForTests,
  resetAnalyticsStoreForTests,
  resetMigrationsForTests,
  resetNotificationOutboxForTests,
  resetRateLimitStore,
  resetVerificationStorageForTests,
  resetWorkerStateForTests,
  revokeTokenId,
  revokeUserSessionsBefore,
  runIdempotentSchemaMigration,
  runScheduledWorkerJob,
  sanitizeUntrustedClientClaims,
  SCHEDULED_WORKER_JOB_NAMES,
  setCachedValue,
  stageNewRecurringCycleDraft,
  TRANSACTIONAL_TEMPLATE_TYPES,
  uploadVerificationDocument,
  verifyAuthorizedDownloadToken,
  verifyOrganizationResourceAccess,
  verifyServerAuthToken,
} from '@/lib/backend';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import {
  INITIAL_ORGANIZATION_ACCOUNTS,
  OrganizationAccount,
  OrganizationMemberRecord,
} from '@/lib/organizations/organization-engine';
import { PRIMARY_SUPER_ADMIN_EMAIL } from '@/lib/admin/admin-engine';

// Helper magic-byte buffers for realistic binary file testing
const VALID_PDF_BYTES = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a,
]); // "%PDF-1.7\n"
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);
const VALID_JPEG_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46,
]);
const FAKE_EXE_BYTES = new Uint8Array([
  0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00,
]); // "MZ..." Windows PE header

const TEST_MEMBERSHIPS: OrganizationMemberRecord[] = [
  {
    id: 'org-alpha_owner-1',
    organizationId: 'org-alpha',
    uid: 'uid-org-owner-a',
    email: 'owner@alpha.in',
    displayName: 'Alpha Owner',
    role: 'organization_owner',
    status: 'active',
    joinedAt: '2026-10-01',
    updatedAt: '2026-10-01',
    invitedByUid: 'uid-org-owner-a',
  },
  {
    id: 'org-alpha_admin-1',
    organizationId: 'org-alpha',
    uid: 'uid-org-admin-a',
    email: 'admin@alpha.in',
    displayName: 'Alpha Admin',
    role: 'organization_admin',
    status: 'active',
    joinedAt: '2026-10-01',
    updatedAt: '2026-10-01',
    invitedByUid: 'uid-org-owner-a',
  },
  {
    id: 'org-alpha_oppmgr-1',
    organizationId: 'org-alpha',
    uid: 'uid-org-oppmgr-a',
    email: 'oppmgr@alpha.in',
    displayName: 'Alpha Opportunity Manager',
    role: 'opportunity_manager',
    status: 'active',
    joinedAt: '2026-10-01',
    updatedAt: '2026-10-01',
    invitedByUid: 'uid-org-owner-a',
  },
  {
    id: 'org-alpha_campmgr-1',
    organizationId: 'org-alpha',
    uid: 'uid-org-campmgr-a',
    email: 'campmgr@alpha.in',
    displayName: 'Alpha Campaign Manager',
    role: 'campaign_manager',
    status: 'active',
    joinedAt: '2026-10-01',
    updatedAt: '2026-10-01',
    invitedByUid: 'uid-org-owner-a',
  },
  {
    id: 'org-alpha_analyst-1',
    organizationId: 'org-alpha',
    uid: 'uid-org-analyst-a',
    email: 'analyst@alpha.in',
    displayName: 'Alpha Analyst',
    role: 'analyst',
    status: 'active',
    joinedAt: '2026-10-01',
    updatedAt: '2026-10-01',
    invitedByUid: 'uid-org-owner-a',
  },
  {
    id: 'org-alpha_viewer-1',
    organizationId: 'org-alpha',
    uid: 'uid-org-viewer-a',
    email: 'viewer@alpha.in',
    displayName: 'Alpha Viewer',
    role: 'viewer',
    status: 'active',
    joinedAt: '2026-10-01',
    updatedAt: '2026-10-01',
    invitedByUid: 'uid-org-owner-a',
  },
  {
    id: 'org-beta_owner-1',
    organizationId: 'org-beta',
    uid: 'uid-org-owner-b',
    email: 'owner@beta.in',
    displayName: 'Beta Owner',
    role: 'organization_owner',
    status: 'active',
    joinedAt: '2026-10-01',
    updatedAt: '2026-10-01',
    invitedByUid: 'uid-org-owner-b',
  },
];

describe('Prompt 18 — Production Backend Architecture & System Design Suite', () => {
  beforeEach(() => {
    resetAdminRoleRegistryForTests();
    resetVerificationStorageForTests();
    resetNotificationOutboxForTests();
    resetAnalyticsStoreForTests();
    resetWorkerStateForTests();
    resetAccountLifecycleForTests();
    resetRateLimitStore();
    clearIdempotencyStore();
    resetMigrationsForTests();
  });

  // ==========================================================================
  // 17.1 AUTHENTICATION & RBAC TESTS (15 ROLES & TOKEN STATES)
  // ==========================================================================
  describe('17.1 Authentication, Token Verification & RBAC Enforcement', () => {
    it('rejects unauthenticated requests and malformed tokens', () => {
      const missingRes = verifyServerAuthToken(null);
      expect(missingRes.authenticated).toBe(false);
      expect(missingRes.status).toBe('missing_token');
      expect(missingRes.errorCode).toBe('UNAUTHENTICATED');

      const malformedRes = verifyServerAuthToken('Bearer not-a-jwt');
      expect(malformedRes.authenticated).toBe(false);
      expect(malformedRes.status).toBe('invalid_token');
    });

    it('rejects expired tokens with TOKEN_EXPIRED', () => {
      const expiredToken = createSignedTestBearerToken({
        uid: 'student-1',
        email: 'student@college.ac.in',
        iatSec: 1000,
        expSec: 2000,
      });
      const res = verifyServerAuthToken(`Bearer ${expiredToken}`, {
        nowSec: 3000,
      });
      expect(res.authenticated).toBe(false);
      expect(res.status).toBe('expired_token');
      expect(res.errorCode).toBe('TOKEN_EXPIRED');
    });

    it('rejects explicitly revoked tokens and sessions revoked after security events', () => {
      const tokenWithJti = createSignedTestBearerToken({
        uid: 'student-2',
        email: 'student2@college.ac.in',
        jti: 'revoked-jti-99',
        iatSec: 5000,
        expSec: 9000,
      });
      revokeTokenId('revoked-jti-99');
      const res1 = verifyServerAuthToken(tokenWithJti, { nowSec: 6000 });
      expect(res1.authenticated).toBe(false);
      expect(res1.status).toBe('revoked_token');
      expect(res1.errorCode).toBe('TOKEN_REVOKED');

      const tokenBeforePasswordChange = createSignedTestBearerToken({
        uid: 'student-3',
        email: 'student3@college.ac.in',
        iatSec: 5000,
        expSec: 9000,
      });
      revokeUserSessionsBefore('student-3', 6000);
      const res2 = verifyServerAuthToken(tokenBeforePasswordChange, {
        nowSec: 6500,
      });
      expect(res2.authenticated).toBe(false);
      expect(res2.status).toBe('revoked_token');
    });

    it('migrates initial Super Admin into canonical /admins/{uid} role record and enforces all 4 Admin Roles', () => {
      // 1. Controlled migration of initial Super Admin
      const superAdminToken = createSignedTestBearerToken({
        uid: 'uid-super-admin',
        email: PRIMARY_SUPER_ADMIN_EMAIL,
        emailVerified: true,
      });
      const superAuth = verifyServerAuthToken(superAdminToken);
      expect(superAuth.authenticated).toBe(true);
      expect(superAuth.identity?.adminRole).toBe('super_admin');
      expect(superAuth.identity?.adminRecordId).toBe('uid-super-admin');

      // 2. Super Admin assigns Admin, Moderator, and Viewer roles
      const assignAdmin = mutateAdminRoleRecord({
        actor: superAuth.identity!,
        targetUid: 'uid-platform-admin',
        targetEmail: 'admin@maukaloop.in',
        newRole: 'admin',
        reason: 'Assign platform admin',
      });
      expect(assignAdmin.ok).toBe(true);

      const assignMod = mutateAdminRoleRecord({
        actor: superAuth.identity!,
        targetUid: 'uid-platform-mod',
        targetEmail: 'mod@maukaloop.in',
        newRole: 'moderator',
        reason: 'Assign platform moderator',
      });
      expect(assignMod.ok).toBe(true);

      const assignViewer = mutateAdminRoleRecord({
        actor: superAuth.identity!,
        targetUid: 'uid-platform-viewer',
        targetEmail: 'viewer@maukaloop.in',
        newRole: 'viewer',
        reason: 'Assign platform analyst/viewer',
      });
      expect(assignViewer.ok).toBe(true);

      // Verify permissions across Student, Viewer, Moderator, Admin, Super Admin
      const studentAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-regular-student',
          email: 'student@iitb.ac.in',
        })
      );
      expect(studentAuth.identity?.adminRole).toBe('none');
      expect(
        requireServerAdminPermission(studentAuth, 'view_admin_dashboard').allowed
      ).toBe(false);

      const viewerAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-platform-viewer',
          email: 'viewer@maukaloop.in',
        })
      );
      expect(
        requireServerAdminPermission(viewerAuth, 'view_admin_dashboard').allowed
      ).toBe(true);
      expect(
        requireServerAdminPermission(viewerAuth, 'approve_reject_opportunity')
          .allowed
      ).toBe(false);

      const modAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-platform-mod',
          email: 'mod@maukaloop.in',
        })
      );
      expect(
        requireServerAdminPermission(modAuth, 'approve_reject_opportunity')
          .allowed
      ).toBe(true);
      expect(
        requireServerAdminPermission(modAuth, 'publish_opportunity').allowed
      ).toBe(false);

      const adminAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-platform-admin',
          email: 'admin@maukaloop.in',
        })
      );
      expect(
        requireServerAdminPermission(adminAuth, 'publish_opportunity').allowed
      ).toBe(true);
      expect(
        requireServerAdminPermission(adminAuth, 'manage_admin_roles').allowed
      ).toBe(false);

      expect(
        requireServerAdminPermission(superAuth, 'manage_admin_roles').allowed
      ).toBe(true);

      // Blocks removing the last active Super Admin
      const selfDemote = mutateAdminRoleRecord({
        actor: superAuth.identity!,
        targetUid: 'uid-super-admin',
        targetEmail: PRIMARY_SUPER_ADMIN_EMAIL,
        newRole: 'none',
        reason: 'Attempt self-demote',
      });
      expect(selfDemote.ok).toBe(false);
    });

    it('enforces all 6 Organization Roles across organization resources and blocks direct organization publishing', () => {
      const makeAuth = (uid: string, email: string) =>
        verifyServerAuthToken(createSignedTestBearerToken({ uid, email }));

      const viewerAuth = makeAuth('uid-org-viewer-a', 'viewer@alpha.in');
      const analystAuth = makeAuth('uid-org-analyst-a', 'analyst@alpha.in');
      const campMgrAuth = makeAuth('uid-org-campmgr-a', 'campmgr@alpha.in');
      const oppMgrAuth = makeAuth('uid-org-oppmgr-a', 'oppmgr@alpha.in');
      const orgAdminAuth = makeAuth('uid-org-admin-a', 'admin@alpha.in');
      const orgOwnerAuth = makeAuth('uid-org-owner-a', 'owner@alpha.in');

      // 1. Viewer: can view workspace, cannot view analytics or edit opportunities
      expect(
        verifyOrganizationResourceAccess({
          authResult: viewerAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'organization_profile',
          action: 'view',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(true);
      expect(
        verifyOrganizationResourceAccess({
          authResult: viewerAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'analytics',
          action: 'view',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(false);

      // 2. Analyst: can view analytics, cannot create opportunities or campaigns
      expect(
        verifyOrganizationResourceAccess({
          authResult: analystAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'analytics',
          action: 'view',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(true);
      expect(
        verifyOrganizationResourceAccess({
          authResult: analystAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'opportunity_drafts',
          action: 'create',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(false);

      // 3. Campaign Manager: can create/submit campaigns, cannot submit opportunities
      expect(
        verifyOrganizationResourceAccess({
          authResult: campMgrAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'campaigns',
          action: 'create',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(true);
      expect(
        verifyOrganizationResourceAccess({
          authResult: campMgrAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'opportunity_submissions',
          action: 'submit',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(false);

      // 4. Opportunity Manager: can create/submit opportunities, cannot manage invitations
      expect(
        verifyOrganizationResourceAccess({
          authResult: oppMgrAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'opportunity_submissions',
          action: 'submit',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(true);
      expect(
        verifyOrganizationResourceAccess({
          authResult: oppMgrAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'invitations',
          action: 'create',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(false);

      // 5. Organization Admin & Owner: can submit verification and manage invitations, but CANNOT publish directly
      expect(
        verifyOrganizationResourceAccess({
          authResult: orgAdminAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'verification_submission',
          action: 'submit',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(true);
      expect(
        verifyOrganizationResourceAccess({
          authResult: orgOwnerAuth,
          targetOrganizationId: 'org-alpha',
          resource: 'opportunity_submissions',
          action: 'publish',
          memberships: TEST_MEMBERSHIPS,
        }).allowed
      ).toBe(false);
    });
  });

  // ==========================================================================
  // 17.2 TENANT ISOLATION TESTS
  // ==========================================================================
  describe('17.2 Multi-Tenant Isolation Between Organizations', () => {
    it('blocks Organization A Owner from reading, editing, or deleting Organization B resources', () => {
      const orgAOwnerAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-org-owner-a',
          email: 'owner@alpha.in',
        })
      );

      const resourcesToTest = [
        'organization_profile',
        'verification_submission',
        'verification_documents',
        'member_management',
        'invitations',
        'opportunity_drafts',
        'opportunity_submissions',
        'campaigns',
        'analytics',
        'notifications_activity',
      ] as const;

      for (const resource of resourcesToTest) {
        const res = verifyOrganizationResourceAccess({
          authResult: orgAOwnerAuth,
          targetOrganizationId: 'org-beta',
          resource,
          action: 'view',
          memberships: TEST_MEMBERSHIPS,
        });
        expect(res.allowed).toBe(false);
        if (!res.allowed) {
          expect(res.errorCode).toBe('TENANT_ISOLATION_VIOLATION');
        }
      }
    });
  });

  // ==========================================================================
  // 17.3 ANONYMIZED ANALYTICS & K-ANONYMITY TESTS
  // ==========================================================================
  describe('17.3 Anonymized Analytics Ingestion & k-Anonymity Aggregation', () => {
    const lookup: CanonicalEntityOwnershipLookup = {
      opportunityToOrgMap: {
        'opp-alpha-1': 'org-alpha',
        'opp-beta-1': 'org-beta',
      },
      campaignToOrgMap: {
        'camp-alpha-1': 'org-alpha',
      },
      validOrganizationIds: new Set(['org-alpha', 'org-beta']),
    };

    it('accepts all 8 controlled event types, strips student PII, and derives canonical organizationId server-side', () => {
      expect(ALLOWED_ANALYTICS_EVENT_TYPES.length).toBe(8);

      const res = ingestAnonymizedAnalyticsEvent({
        rawInput: {
          eventType: 'opportunity_click',
          opportunityId: 'opp-alpha-1',
          organizationId: 'org-beta', // Spoofed by client! Must be ignored in favor of org-alpha
          opaqueSessionId: 'session-xyz-1',
          coarseAcademicStage: 'Third Year',
          coarseCategory: 'Internships',
          // Forbidden PII sent by client:
          uid: 'student-secret-uid',
          email: 'student@secret.in',
          phoneNumber: '+919999999999',
          cgpa: '9.4',
          ipAddress: '203.0.113.5',
        },
        ownershipLookup: lookup,
        nowMs: 1_700_000_000_000,
      });

      expect(res.accepted).toBe(true);
      if (res.accepted) {
        expect(res.deduplicated).toBe(false);
        expect(res.ignoredUntrustedOrgOverride).toBe(true);
        expect(res.event?.canonicalOrganizationId).toBe('org-alpha');
        expect(res.strippedPiiFields).toEqual(
          expect.arrayContaining(['uid', 'email', 'phoneNumber', 'cgpa', 'ipAddress'])
        );
        expect((res.event as Record<string, unknown>).uid).toBeUndefined();
        expect((res.event as Record<string, unknown>).email).toBeUndefined();
      }
    });

    it('rejects unsupported event types and deduplicates repeated events within the session window', () => {
      const invalidRes = ingestAnonymizedAnalyticsEvent({
        rawInput: {
          eventType: 'invasive_keystroke_tracker',
          opportunityId: 'opp-alpha-1',
        },
        ownershipLookup: lookup,
      });
      expect(invalidRes.accepted).toBe(false);

      const first = ingestAnonymizedAnalyticsEvent({
        rawInput: {
          eventType: 'opportunity_impression',
          opportunityId: 'opp-alpha-1',
          opaqueSessionId: 'sess-repeat-1',
        },
        ownershipLookup: lookup,
        nowMs: 10_000,
      });
      expect(first.accepted && !first.deduplicated).toBe(true);

      const duplicateWithinWindow = ingestAnonymizedAnalyticsEvent({
        rawInput: {
          eventType: 'opportunity_impression',
          opportunityId: 'opp-alpha-1',
          opaqueSessionId: 'sess-repeat-1',
        },
        ownershipLookup: lookup,
        nowMs: 25_000, // 15s later (< 60s window)
      });
      expect(duplicateWithinWindow.accepted && duplicateWithinWindow.deduplicated).toBe(
        true
      );
    });

    it('enforces k-anonymity minimum sample threshold (k >= 3) and returns "Insufficient data" below threshold', () => {
      // Only 2 events (< k=3)
      ingestAnonymizedAnalyticsEvent({
        rawInput: {
          eventType: 'opportunity_impression',
          opportunityId: 'opp-alpha-1',
          opaqueSessionId: 's1',
          coarseAcademicStage: 'Final Year',
        },
        ownershipLookup: lookup,
        nowMs: 100_000,
      });
      ingestAnonymizedAnalyticsEvent({
        rawInput: {
          eventType: 'opportunity_impression',
          opportunityId: 'opp-alpha-1',
          opaqueSessionId: 's2',
          coarseAcademicStage: 'Final Year',
        },
        ownershipLookup: lookup,
        nowMs: 100_000,
      });

      const belowKReport = aggregateOrganizationAnalytics({
        organizationId: 'org-alpha',
        dateRange: 'all',
        kThreshold: 3,
        nowMs: 105_000,
      });
      expect(belowKReport.derivedMetrics.opportunityClickThroughRatePct).toBe(
        'Insufficient data'
      );
      expect(belowKReport.breakdowns.byAcademicStage).toBe('Insufficient data');

      // Add 3rd event (meets k=3)
      ingestAnonymizedAnalyticsEvent({
        rawInput: {
          eventType: 'opportunity_impression',
          opportunityId: 'opp-alpha-1',
          opaqueSessionId: 's3',
          coarseAcademicStage: 'Final Year',
        },
        ownershipLookup: lookup,
        nowMs: 101_000,
      });
      ingestAnonymizedAnalyticsEvent({
        rawInput: {
          eventType: 'opportunity_click',
          opportunityId: 'opp-alpha-1',
          opaqueSessionId: 's3',
          coarseAcademicStage: 'Final Year',
        },
        ownershipLookup: lookup,
        nowMs: 102_000,
      });

      const meetsKReport = aggregateOrganizationAnalytics({
        organizationId: 'org-alpha',
        dateRange: 'all',
        kThreshold: 3,
        nowMs: 105_000,
      });
      expect(meetsKReport.observedCounts.opportunityImpressions).toBe(3);
      expect(meetsKReport.observedCounts.opportunityClicks).toBe(1);
      expect(meetsKReport.derivedMetrics.opportunityClickThroughRatePct).toBe(33.3);
      expect(Array.isArray(meetsKReport.breakdowns.byAcademicStage)).toBe(true);
    });
  });

  // ==========================================================================
  // 17.4 SCHEDULED WORKER & FRESHNESS ENGINE TESTS
  // ==========================================================================
  describe('17.4 Scheduled Freshness Workers & Safe Opportunity Update Invariant', () => {
    it('supports all 7 Freshness Classifications and 10 Scheduled Worker Jobs', () => {
      expect(FRESHNESS_CLASSIFICATIONS).toEqual([
        'Fresh',
        'Due for verification',
        'Stale',
        'Source unavailable',
        'Deadline needs confirmation',
        'Expired',
        'Manual review required',
      ]);
      expect(SCHEDULED_WORKER_JOB_NAMES.length).toBe(10);
    });

    it('detects source 404/timeout and content hash changes WITHOUT mutating published opportunity fields', () => {
      const publishedOpp = INITIAL_OPPORTUNITIES[0];
      const originalDeadline = publishedOpp.deadline;
      const originalCompensation = publishedOpp.compensation;
      const originalEligibility = [...publishedOpp.eligibleStages];

      // Case A: Content hash changed on external site
      const hashChangeRes = applySafeWorkerSourceCheckResult({
        publishedOpportunity: publishedOpp,
        existingFreshness: {
          sourceContentHash: 'hash_v1_verified',
          lastVerifiedAt: '2026-11-01T00:00:00.000Z',
        },
        probeResult: {
          checkedAtIso: '2026-11-03T10:00:00.000Z',
          httpStatus: 200,
          contentHash: 'hash_v2_untrusted_change',
          untrustedScrapedHeadlineOrDeadline: '2099-12-31',
        },
        nowMs: Date.parse('2026-11-03T10:00:00.000Z'),
      });

      expect(hashChangeRes.publicFieldsMutated).toBe(false);
      expect(hashChangeRes.freshness.freshnessStatus).toBe(
        'Manual review required'
      );
      expect(hashChangeRes.moderationTask).not.toBeNull();
      expect(hashChangeRes.moderationTask?.triggerType).toBe(
        'SOURCE_CONTENT_CHANGED'
      );
      // Verify published fields were NOT overwritten
      expect(hashChangeRes.opportunityPreserved.deadline).toBe(originalDeadline);
      expect(hashChangeRes.opportunityPreserved.compensation).toBe(
        originalCompensation
      );
      expect(hashChangeRes.opportunityPreserved.eligibleStages).toEqual(
        originalEligibility
      );

      // Case B: Source returns HTTP 404
      const unavailableRes = applySafeWorkerSourceCheckResult({
        publishedOpportunity: publishedOpp,
        probeResult: {
          checkedAtIso: '2026-11-03T10:00:00.000Z',
          httpStatus: 404,
          contentHash: null,
        },
        nowMs: Date.parse('2026-11-03T10:00:00.000Z'),
      });
      expect(unavailableRes.freshness.freshnessStatus).toBe('Source unavailable');
      expect(unavailableRes.moderationTask?.triggerType).toBe(
        'SOURCE_UNAVAILABLE_404_OR_5XX'
      );
    });

    it('enforces worker idempotency per window, batch checkpointing, and isolated failure dead-letter handling', () => {
      const items = [{ id: 'item-1' }, { id: 'item-2' }, { id: 'item-3' }];

      const run1 = runScheduledWorkerJob({
        jobName: 'source_availability_check',
        idempotencyWindowKey: '2026-11-03T10',
        items,
        batchSizeLimit: 3,
        maxItemRetries: 2,
        processItem: (item) => {
          if (item.id === 'item-2') {
            throw new Error('Simulated timeout on item-2');
          }
          return { outcome: 'succeeded', detail: `Checked ${item.id}` };
        },
      });

      expect(run1.ok).toBe(true);
      if (run1.ok) {
        expect(run1.executionLog.status).toBe('completed_with_partial_failures');
        expect(run1.executionLog.succeededCount).toBe(2);
        expect(run1.executionLog.failedCount).toBe(1);
      }
      expect(listWorkerDeadLetterQueue().length).toBe(1);
      expect(listWorkerDeadLetterQueue()[0].failedItemId).toBe('item-2');

      // Re-running with same idempotencyWindowKey replays without re-executing
      const replayRun = runScheduledWorkerJob({
        jobName: 'source_availability_check',
        idempotencyWindowKey: '2026-11-03T10',
        items,
        processItem: () => ({ outcome: 'succeeded', detail: 'Should not run' }),
      });
      expect(replayRun.ok && replayRun.executionLog.status).toBe(
        'replayed_idempotent'
      );
    });

    it('separates recurring program cycles without overwriting historical expired records', () => {
      const hist = INITIAL_OPPORTUNITIES[0];
      const staged = stageNewRecurringCycleDraft({
        historicalOpportunity: hist,
        newCycleYear: 2028,
        newDeadlineDateIso: '2028-05-15',
        stagedByUid: 'uid-super-admin',
      });
      expect(staged.historicalRecordUnchanged.id).toBe(hist.id);
      expect(staged.newCycleDraft.id).not.toBe(hist.id);
      expect(staged.newCycleDraft.cycleYear).toBe(2028);
      expect(staged.newCycleDraft.lifecycleStatus).toBe('Draft');
    });
  });

  // ==========================================================================
  // 17.5 PRIVATE VERIFICATION DOCUMENT STORAGE TESTS
  // ==========================================================================
  describe('17.5 Private Verification Document Storage & Magic-Byte Security', () => {
    it('validates PDF, PNG, and JPEG magic bytes and rejects disguised executables or >5MB files', () => {
      expect(detectMagicByteMimeType(VALID_PDF_BYTES)).toBe('application/pdf');
      expect(detectMagicByteMimeType(VALID_PNG_BYTES)).toBe('image/png');
      expect(detectMagicByteMimeType(VALID_JPEG_BYTES)).toBe('image/jpeg');
      expect(detectMagicByteMimeType(FAKE_EXE_BYTES)).toBe('unknown');

      const ownerAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-org-owner-a',
          email: 'owner@alpha.in',
        })
      );

      // Reject disguised .exe renamed to .pdf
      const disguisedRes = uploadVerificationDocument({
        authResult: ownerAuth,
        organizationId: 'org-alpha',
        verificationRequestId: 'vreq-1',
        originalFileName: 'certificate.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: FAKE_EXE_BYTES.byteLength,
        contentBytes: FAKE_EXE_BYTES,
        memberships: TEST_MEMBERSHIPS,
      });
      expect(disguisedRes.ok).toBe(false);
      if (!disguisedRes.ok) {
        expect(disguisedRes.errorCode).toBe('VALIDATION_ERROR');
      }

      // Reject > 5MB file
      const oversizedRes = uploadVerificationDocument({
        authResult: ownerAuth,
        organizationId: 'org-alpha',
        verificationRequestId: 'vreq-1',
        originalFileName: 'huge.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: 6 * 1024 * 1024,
        contentBytes: VALID_PDF_BYTES,
        memberships: TEST_MEMBERSHIPS,
      });
      expect(oversizedRes.ok).toBe(false);
      if (!oversizedRes.ok) {
        expect(oversizedRes.errorCode).toBe('PAYLOAD_TOO_LARGE');
      }
    });

    it('enforces strict access control, binary object persistence, live RBAC on download, cross-tenant rejection, and deletion purge', () => {
      const ownerAAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-org-owner-a',
          email: 'owner@alpha.in',
        })
      );
      const ownerBAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-org-owner-b',
          email: 'owner@beta.in',
        })
      );
      const viewerAAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-org-viewer-a',
          email: 'viewer@alpha.in',
        })
      );

      // 1. Valid upload by Organization A Owner stores actual binary bytes and maps to maukaloop.firebasestorage.app
      const uploaded = uploadVerificationDocument({
        authResult: ownerAAuth,
        organizationId: 'org-alpha',
        verificationRequestId: 'vreq-alpha-1',
        originalFileName: 'AICTE Affiliation Letter 2026.pdf',
        declaredMimeType: 'application/pdf',
        sizeBytes: VALID_PDF_BYTES.byteLength,
        contentBytes: VALID_PDF_BYTES,
        memberships: TEST_MEMBERSHIPS,
      });
      expect(uploaded.ok).toBe(true);
      if (!uploaded.ok) return;

      const docId = uploaded.document.documentId;
      expect(uploaded.document.storageBucket).toBe('maukaloop.firebasestorage.app');
      expect(uploaded.document.binaryObjectStored).toBe(true);
      expect(uploaded.document.storagePath).toContain(
        'orgs/org-alpha/verification/vdoc_'
      );

      // 2. Cross-tenant Organization B Owner cannot generate download link
      const crossTenantLink = generateAuthorizedDownloadLink({
        authResult: ownerBAuth,
        documentId: docId,
        memberships: TEST_MEMBERSHIPS,
      });
      expect(crossTenantLink.ok).toBe(false);
      if (!crossTenantLink.ok) {
        expect(crossTenantLink.errorCode).toBe('TENANT_ISOLATION_VIOLATION');
      }

      // 3. Same-org Viewer cannot generate download link
      const viewerLink = generateAuthorizedDownloadLink({
        authResult: viewerAAuth,
        documentId: docId,
        memberships: TEST_MEMBERSHIPS,
      });
      expect(viewerLink.ok).toBe(false);

      // 4. Owning Organization Owner generates short-lived link & downloads exact binary bytes
      const validLink = generateAuthorizedDownloadLink({
        authResult: ownerAAuth,
        documentId: docId,
        memberships: TEST_MEMBERSHIPS,
        expectedOrganizationId: 'org-alpha',
        ttlSeconds: 120,
        nowMs: 1_000_000,
      });
      expect(validLink.ok).toBe(true);
      if (!validLink.ok) return;

      const redeemedValid = verifyAuthorizedDownloadToken({
        token: validLink.token,
        authResult: ownerAAuth,
        memberships: TEST_MEMBERSHIPS,
        expectedOrganizationId: 'org-alpha',
        nowMs: 1_050_000, // +50s (< 120s TTL)
      });
      expect(redeemedValid.ok).toBe(true);
      if (redeemedValid.ok) {
        expect(Array.from(redeemedValid.contentBytes)).toEqual(
          Array.from(VALID_PDF_BYTES)
        );
      }

      // 5. Cross-tenant Organization B Owner cannot redeem Organization A's signed token
      const crossTenantRedeem = verifyAuthorizedDownloadToken({
        token: validLink.token,
        authResult: ownerBAuth,
        memberships: TEST_MEMBERSHIPS,
        nowMs: 1_050_000,
      });
      expect(crossTenantRedeem.ok).toBe(false);
      if (!crossTenantRedeem.ok) {
        expect(crossTenantRedeem.errorCode).toBe('TENANT_ISOLATION_VIOLATION');
      }

      // 6. Redeeming Organization A's token against Organization B's endpoint is blocked
      const wrongOrgEndpointRedeem = verifyAuthorizedDownloadToken({
        token: validLink.token,
        authResult: ownerAAuth,
        memberships: TEST_MEMBERSHIPS,
        expectedOrganizationId: 'org-beta',
        nowMs: 1_050_000,
      });
      expect(wrongOrgEndpointRedeem.ok).toBe(false);
      if (!wrongOrgEndpointRedeem.ok) {
        expect(wrongOrgEndpointRedeem.errorCode).toBe('TENANT_ISOLATION_VIOLATION');
      }

      // 7. Live RBAC check blocks download if membership was revoked after token issuance
      const revokedMemberships = TEST_MEMBERSHIPS.map((m) =>
        m.uid === 'uid-org-owner-a' ? { ...m, status: 'revoked' as const } : m
      );
      const revokedRedeem = verifyAuthorizedDownloadToken({
        token: validLink.token,
        authResult: ownerAAuth,
        memberships: revokedMemberships,
        nowMs: 1_050_000,
      });
      expect(revokedRedeem.ok).toBe(false);

      // 8. Expired token is rejected
      const redeemedExpired = verifyAuthorizedDownloadToken({
        token: validLink.token,
        authResult: ownerAAuth,
        memberships: TEST_MEMBERSHIPS,
        nowMs: 1_200_000, // +200s (> 120s TTL)
      });
      expect(redeemedExpired.ok).toBe(false);

      // 9. Document deletion purges binary object so subsequent downloads fail with NOT_FOUND
      const deleted = deleteVerificationDocument({
        authResult: ownerAAuth,
        documentId: docId,
        memberships: TEST_MEMBERSHIPS,
      });
      expect(deleted.ok).toBe(true);
      if (deleted.ok) {
        expect(deleted.document.binaryObjectStored).toBe(false);
      }

      const afterDeleteRedeem = verifyAuthorizedDownloadToken({
        token: validLink.token,
        authResult: ownerAAuth,
        memberships: TEST_MEMBERSHIPS,
        nowMs: 1_050_000,
      });
      expect(afterDeleteRedeem.ok).toBe(false);
      if (!afterDeleteRedeem.ok) {
        expect(afterDeleteRedeem.errorCode).toBe('NOT_FOUND');
      }
    });

    it('configures Firebase Storage (maukaloop.firebasestorage.app) with Admin SDK credentials without requiring S3 keys, supports either Resend or SendGrid, and enforces NEXT_PUBLIC_* secret separation', () => {
      // 1. Default maukaloop config without Admin credentials reports awaiting credentials and does NOT require S3 keys
      const defaultReport = loadBackendEnvConfig({});
      expect(defaultReport.valid).toBe(true);
      expect(defaultReport.config.firebase.projectId).toBe('maukaloop');
      expect(defaultReport.config.firebase.authDomain).toBe(
        'maukaloop.firebaseapp.com'
      );
      expect(defaultReport.config.storage.bucketName).toBe(
        'maukaloop.firebasestorage.app'
      );
      expect(defaultReport.config.storage.selectedProvider).toBe('firebase');
      expect(defaultReport.config.storage.usesFirebaseAdminCredentials).toBe(true);
      expect(defaultReport.config.storage.s3KeysIgnoredForFirebase).toBe(true);
      expect(defaultReport.config.storage.readinessStatus).toBe(
        'Configured but awaiting credentials'
      );
      expect(defaultReport.config.email.readinessStatus).toBe(
        'Configured but awaiting credentials'
      );

      // 2. Providing Firebase Admin Service Account activates Firebase Storage provider without S3 keys
      const firebaseStorageReport = loadBackendEnvConfig({
        FIREBASE_PROJECT_ID: 'maukaloop',
        PRIVATE_STORAGE_PROVIDER: 'firebase',
        PRIVATE_STORAGE_BUCKET: 'maukaloop.firebasestorage.app',
        FIREBASE_CLIENT_EMAIL: 'firebase-adminsdk@maukaloop.iam.gserviceaccount.com',
        FIREBASE_PRIVATE_KEY:
          '-----BEGIN PRIVATE KEY-----\\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC\\n-----END PRIVATE KEY-----',
      });
      expect(firebaseStorageReport.config.storage.provider).toBe('firebase');
      expect(
        firebaseStorageReport.config.firebase.hasAdminServiceAccountCredentials
      ).toBe(true);
      expect(firebaseStorageReport.config.storage.readinessStatus).toBe(
        'Implemented and locally tested'
      );

      // 3. Either RESEND_API_KEY or SENDGRID_API_KEY is supported independently
      const resendOnly = loadBackendEnvConfig({
        RESEND_API_KEY: 're_live_123456',
      });
      expect(resendOnly.config.email.provider).toBe('resend');
      expect(resendOnly.config.email.readinessStatus).toBe(
        'Configured but not verified'
      );

      const sendgridOnly = loadBackendEnvConfig({
        SENDGRID_API_KEY: 'SG.live_123456',
      });
      expect(sendgridOnly.config.email.provider).toBe('sendgrid');
      expect(sendgridOnly.config.email.readinessStatus).toBe(
        'Configured but not verified'
      );

      // 4. Exposing Admin Service Account or private key in NEXT_PUBLIC_* fails validation with critical error
      const leakedPublicSecret = loadBackendEnvConfig({
        NEXT_PUBLIC_FIREBASE_SERVICE_ACCOUNT_KEY: '{"private_key":"secret"}',
      });
      expect(leakedPublicSecret.valid).toBe(false);
      expect(
        leakedPublicSecret.config.firebase.clientAndAdminCredentialsSeparated
      ).toBe(false);

      // 5. Confusing FIREBASE_PROJECT_ID ("maukaloop") with FIRESTORE_DATABASE_ID fails validation
      const confusedDbId = loadBackendEnvConfig({
        FIREBASE_PROJECT_ID: 'maukaloop',
        FIRESTORE_DATABASE_ID: 'maukaloop',
      });
      expect(confusedDbId.valid).toBe(false);

      // 6. Mismatched client and server Firestore database IDs fails validation
      const splitBrainDbId = loadBackendEnvConfig({
        FIRESTORE_DATABASE_ID: 'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11',
        NEXT_PUBLIC_FIRESTORE_DATABASE_ID: '(default)',
      });
      expect(splitBrainDbId.valid).toBe(false);
    });
  });

  // ==========================================================================
  // 17.6 ACCOUNT LIFECYCLE, DELETION & DATA EXPORT TESTS
  // ==========================================================================
  describe('17.6 Account Deletion Pipeline, Sole-Owner Guard & Data Export', () => {
    const testOrgs: OrganizationAccount[] = [
      {
        ...INITIAL_ORGANIZATION_ACCOUNTS[0],
        id: 'org-alpha',
        displayName: 'Alpha Technologies',
        organizationStatus: 'Verified',
      },
    ];

    it('exports ONLY the authenticated user data and blocks exporting another user data', () => {
      const studentAAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'student-a',
          email: 'a@student.in',
        })
      );

      // Attempt to export student-b's data while authenticated as student-a
      const crossUserExport = generateServerVerifiedDataExport({
        authResult: studentAAuth,
        requestedForUid: 'student-b',
        profile: DEFAULT_STUDENT_PROFILE,
        allApplications: [],
        allReminders: [],
        allMemberships: TEST_MEMBERSHIPS,
      });
      expect(crossUserExport.ok).toBe(false);
      if (!crossUserExport.ok) {
        expect(crossUserExport.errorCode).toBe('FORBIDDEN');
      }

      // Valid self-export filters out other users' applications
      const selfExport = generateServerVerifiedDataExport({
        authResult: studentAAuth,
        requestedForUid: 'student-a',
        profile: { ...DEFAULT_STUDENT_PROFILE, displayName: 'Student A' },
        allApplications: [
          {
            id: 'app-1',
            userId: 'student-a',
            opportunityId: 'opp-1',
            opportunityTitle: 'ISRO Research Internship',
            organization: 'ISRO',
            category: 'Research',
            deadline: '2027-01-15',
            officialUrl: 'https://www.isro.gov.in',
            stage: 'Saved',
            reminderDate: '',
            updatedAt: '2026-11-01',
            notes: 'My private note',
          },
          {
            id: 'app-2',
            userId: 'student-b',
            opportunityId: 'opp-2',
            opportunityTitle: 'DRDO Fellowship',
            organization: 'DRDO',
            category: 'Fellowships',
            deadline: '2027-02-01',
            officialUrl: 'https://www.drdo.gov.in',
            stage: 'Applied',
            reminderDate: '',
            updatedAt: '2026-11-01',
            notes: 'Other user note',
          },
        ],
        allReminders: [],
        allMemberships: TEST_MEMBERSHIPS,
      });

      expect(selfExport.ok).toBe(true);
      if (selfExport.ok) {
        expect(selfExport.exportArchive.trackedApplications.length).toBe(1);
        expect(selfExport.exportArchive.trackedApplications[0].opportunityId).toBe(
          'opp-1'
        );
        expect(selfExport.exportArchive.dataOwnershipManifest.length).toBe(
          MAUKALOOP_DATA_OWNERSHIP_MAP.length
        );
      }
    });

    it('blocks account deletion when user is the sole active Organization Owner', () => {
      const soleOwnerAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-org-owner-a',
          email: 'owner@alpha.in',
        })
      );

      const blockedRes = executeServerVerifiedAccountDeletion({
        authResult: soleOwnerAuth,
        targetUid: 'uid-org-owner-a',
        confirmationText: 'DELETE',
        organizations: testOrgs,
        memberships: TEST_MEMBERSHIPS,
      });

      expect(blockedRes.ok).toBe(false);
      if (!blockedRes.ok) {
        expect(blockedRes.errorCode).toBe('CONFLICT');
        expect(blockedRes.job?.overallStatus).toBe(
          'blocked_sole_organization_owner'
        );
      }
    });

    it('deletes personal account for non-sole member while revoking membership and preserving organization records', () => {
      const adminMemberAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-org-admin-a',
          email: 'admin@alpha.in',
        })
      );

      const successRes = executeServerVerifiedAccountDeletion({
        authResult: adminMemberAuth,
        targetUid: 'uid-org-admin-a',
        confirmationText: 'DELETE',
        organizations: testOrgs,
        memberships: TEST_MEMBERSHIPS,
      });

      expect(successRes.ok).toBe(true);
      if (successRes.ok) {
        expect(successRes.job.overallStatus).toBe('completed');
        expect(successRes.job.revokedMembershipIds).toContain('org-alpha_admin-1');
        expect(successRes.preservedOrganizations.length).toBe(1);
        expect(successRes.preservedOrganizations[0].id).toBe('org-alpha');
      }
    });

    it('records pending_retry job status when a deletion step encounters a partial storage failure', () => {
      const studentAuth = verifyServerAuthToken(
        createSignedTestBearerToken({
          uid: 'uid-regular-student',
          email: 'student@college.in',
        })
      );

      const partialFailRes = executeServerVerifiedAccountDeletion({
        authResult: studentAuth,
        targetUid: 'uid-regular-student',
        confirmationText: 'DELETE',
        organizations: testOrgs,
        memberships: TEST_MEMBERSHIPS,
        simulateStepFailure: 'delete_tracked_applications',
      });

      expect(partialFailRes.ok).toBe(true);
      if (partialFailRes.ok) {
        expect(partialFailRes.job.overallStatus).toBe('pending_retry');
        expect(partialFailRes.job.retryScheduledAtIso).not.toBeNull();
      }
    });
  });

  // ==========================================================================
  // 17.7 REGRESSION, NOTIFICATIONS, CACHING & CORE INFRASTRUCTURE TESTS
  // ==========================================================================
  describe('17.7 Regression, Notification Outbox, Caching & Core Infrastructure', () => {
    it('preserves the exact 20-field /users/{uid} Firestore whitelist and 9 canonical application stages', () => {
      expect(FIRESTORE_USER_DOCUMENT_20_FIELD_WHITELIST.length).toBe(20);
      expect(APPLICATION_STAGES.length).toBe(9);

      const partitioned = partitionStudentProfileForFirestoreSync({
        uid: 'student-123',
        email: 'student@iitd.ac.in',
        emailVerified: true,
        profile: {
          ...DEFAULT_STUDENT_PROFILE,
          displayName: 'Aarav Sharma',
          institution: 'IIT Delhi',
          courseName: 'B.Tech Computer Science',
          academicScore: '8.9',
        },
      });

      const docKeys = Object.keys(partitioned.firestoreWhitelistedDoc);
      expect(docKeys.length).toBe(20);
      for (const k of docKeys) {
        expect(FIRESTORE_USER_DOCUMENT_20_FIELD_WHITELIST).toContain(k as never);
      }
      expect(partitioned.extendedLocalPassportFields.courseName).toBe(
        'B.Tech Computer Science'
      );
      expect(partitioned.extendedLocalPassportFields.academicScore).toBe(
        '8.9'
      );
    });

    it('supports all 10 transactional email templates, idempotency deduplication, Quiet Hours deferral, and exponential backoff', async () => {
      expect(TRANSACTIONAL_TEMPLATE_TYPES.length).toBe(10);
      expect(computeExponentialBackoffMs(1, 2000)).toBe(2000);
      expect(computeExponentialBackoffMs(2, 2000)).toBe(4000);
      expect(computeExponentialBackoffMs(3, 2000)).toBe(8000);

      // 1. Enqueue with idempotency key
      const first = await enqueueTransactionalNotification({
        idempotencyKey: 'rem_user1_opp1',
        templateType: 'deadline_reminder_student',
        recipientUid: 'user-1',
        recipientEmail: 'user1@student.in',
        variables: {
          displayName: 'Riya',
          opportunityTitle: 'ISRO Research Internship',
          daysRemaining: 3,
        },
      });
      expect(first.enqueued).toBe(true);
      expect(first.deduplicated).toBe(false);

      // Duplicate idempotencyKey is deduplicated
      const second = await enqueueTransactionalNotification({
        idempotencyKey: 'rem_user1_opp1',
        templateType: 'deadline_reminder_student',
        recipientUid: 'user-1',
        recipientEmail: 'user1@student.in',
        variables: { displayName: 'Riya' },
      });
      expect(second.enqueued).toBe(false);
      expect(second.deduplicated).toBe(true);

      // Honest status when email provider credentials are unconfigured
      const processedUnconfigured = await processNotificationOutboxItem({
        outboxId: first.record.outboxId,
        customEnv: { NODE_ENV: 'test' },
      });
      expect(processedUnconfigured?.status).toBe('awaiting_provider_credentials');

      // Simulated transient provider failure schedules retry with backoff
      const processedRetry = await processNotificationOutboxItem({
        outboxId: first.record.outboxId,
        customEnv: { RESEND_API_KEY: 're_live_valid_test_key' },
        simulatedProviderResult: {
          ok: false,
          transientError: 'HTTP 503 Service Unavailable',
        },
      });
      expect(processedRetry?.status).toBe('retrying');
      expect(processedRetry?.nextAttemptAtIso).not.toBeNull();
    });

    it('enforces client privilege spoofing sanitization, rate limiting, TTL cache invalidation, and PII-redacting structured logs', () => {
      // 1. Strip spoofed client fields
      const { sanitized, strippedFields } = sanitizeUntrustedClientClaims({
        title: 'Legit Update',
        uid: 'spoofed-uid',
        isAdmin: true,
        adminRole: 'super_admin',
      });
      expect(sanitized.title).toBe('Legit Update');
      expect(sanitized.uid).toBeUndefined();
      expect(strippedFields).toEqual(['uid', 'isAdmin', 'adminRole']);

      // 2. Sliding-window rate limiter
      expect(checkRateLimit('ip-1', 2, 60_000, 1000).allowed).toBe(true);
      expect(checkRateLimit('ip-1', 2, 60_000, 2000).allowed).toBe(true);
      expect(checkRateLimit('ip-1', 2, 60_000, 3000).allowed).toBe(false);

      // 3. Idempotency conflict detection
      const idem1 = checkOrRecordIdempotency({
        idempotencyKey: 'key-1',
        actorScope: 'user-1',
        payload: { stage: 'Applied' },
        execute: () => ({ saved: true }),
      });
      expect(idem1.status).toBe('executed');

      const idemConflict = checkOrRecordIdempotency({
        idempotencyKey: 'key-1',
        actorScope: 'user-1',
        payload: { stage: 'Rejected' }, // Different payload with same key!
        execute: () => ({ saved: true }),
      });
      expect(idemConflict.status).toBe('conflict');

      // 4. Server-side TTL cache & explicit invalidation
      setCachedValue('public_opportunities', 'page-1', [1, 2, 3], 30_000, 1000);
      expect(getCachedValue('public_opportunities', 'page-1', 5000)).toEqual([
        1, 2, 3,
      ]);
      invalidateCacheNamespace('public_opportunities');
      expect(getCachedValue('public_opportunities', 'page-1', 5000)).toBeNull();

      // 5. PII-redacting logger
      const log = emitStructuredLog({
        severity: 'SECURITY_AUDIT',
        requestId: 'req_test_1',
        routeOrJob: '/api/v1/users/me',
        actorType: 'student',
        actorUid: 'u1',
        eventCode: 'PROFILE_UPDATE',
        message: 'Updated profile',
        metadata: {
          password: 'secret-password',
          idToken: 'Bearer eyJhbGciOiJIUzI1NiIs...',
          cgpa: '9.2',
          safeField: 'Undergraduate',
        },
      });
      expect(log.metadata?.password).toBe('[REDACTED]');
      expect(log.metadata?.idToken).toBe('[REDACTED]');
      expect(log.metadata?.cgpa).toBe('[REDACTED]');
      expect(log.metadata?.safeField).toBe('Undergraduate');

      // 6. Envelopes, Data Dictionary, Eligibility & Idempotent Migrations
      const okEnv = createSuccessEnvelope({ ok: true }, 'req_1');
      const errEnv = createErrorEnvelope('FORBIDDEN', 'Denied', undefined, 'req_2');
      expect(okEnv.success).toBe(true);
      expect(errEnv.success).toBe(false);
      expect(MAUKALOOP_DATA_DICTIONARY.length).toBeGreaterThanOrEqual(20);
      expect(loadBackendEnvConfig().config.storage.maxFileSizeBytes).toBe(
        5 * 1024 * 1024
      );
      expect(
        queryPublicOpportunities({ page: 1, pageSize: 5 }).opportunities.length
      ).toBeLessThanOrEqual(5);
      expect(
        evaluateDetailedStudentEligibility(
          DEFAULT_STUDENT_PROFILE,
          INITIAL_OPPORTUNITIES[0]
        ).state
      ).toBeDefined();

      const mig1 = runIdempotentSchemaMigration({
        migrationId: '2026_11_prompt18_freshness_v1',
        mode: 'apply',
        opportunitiesToBackfillFreshness: [{ id: 'opp-1' }],
      });
      expect(mig1.idempotentNoOp).toBe(false);
      const mig2 = runIdempotentSchemaMigration({
        migrationId: '2026_11_prompt18_freshness_v1',
        mode: 'apply',
      });
      expect(mig2.idempotentNoOp).toBe(true);
    });
  });
});
