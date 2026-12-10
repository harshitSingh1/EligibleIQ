import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';

const ROOT = resolve(import.meta.dirname, '../..');
const RULES_PATH = resolve(ROOT, 'firestore.rules');
const FIREBASE_JSON_PATH = resolve(ROOT, 'firebase.json');
const APPLET_CONFIG_PATH = resolve(ROOT, 'firebase-applet-config.json');

const RULES_TEXT = readFileSync(RULES_PATH, 'utf8');
const FIREBASE_JSON = JSON.parse(readFileSync(FIREBASE_JSON_PATH, 'utf8'));
const APPLET_CONFIG = JSON.parse(readFileSync(APPLET_CONFIG_PATH, 'utf8'));

const DEMO_PROJECT_ID = 'demo-eligibleiq-rules-test';

function parseHostPort() {
  const envHost = process.env.FIRESTORE_EMULATOR_HOST;
  if (envHost && envHost.includes(':')) {
    const [host, rawPort] = envHost.split(':');
    const port = Number(rawPort);
    if (host && Number.isFinite(port)) return { host, port };
  }
  return {
    host: FIREBASE_JSON.emulators?.firestore?.host || '127.0.0.1',
    port: Number(FIREBASE_JSON.emulators?.firestore?.port || 8188),
  };
}

let testEnv;

function contexts() {
  return {
    guest: testEnv.unauthenticatedContext(),
    unverifiedStudent: testEnv.authenticatedContext('student_unverified', {
      email: 'unverified@iitb.ac.in',
      email_verified: false,
    }),
    studentA: testEnv.authenticatedContext('student_a', {
      email: 'student.a@iitb.ac.in',
      email_verified: true,
    }),
    studentB: testEnv.authenticatedContext('student_b', {
      email: 'student.b@iitd.ac.in',
      email_verified: true,
    }),
    superAdmin: testEnv.authenticatedContext('admin_super', {
      email: 'super.admin@eligibleiq.in',
      email_verified: true,
    }),
    admin: testEnv.authenticatedContext('admin_platform', {
      email: 'platform.admin@eligibleiq.in',
      email_verified: true,
    }),
    moderator: testEnv.authenticatedContext('admin_mod', {
      email: 'mod@eligibleiq.in',
      email_verified: true,
    }),
    viewer: testEnv.authenticatedContext('admin_viewer', {
      email: 'viewer@eligibleiq.in',
      email_verified: true,
    }),
    revokedAdmin: testEnv.authenticatedContext('admin_revoked', {
      email: 'revoked.admin@eligibleiq.in',
      email_verified: true,
    }),
    forgedClaimsUser: testEnv.authenticatedContext('student_forged', {
      email: 'hacker@evil.test',
      email_verified: true,
      admin: true,
      role: 'super_admin',
    }),
    mismatchedAdminUid: testEnv.authenticatedContext('admin_mismatch', {
      email: 'mismatch@eligibleiq.in',
      email_verified: true,
    }),
    malformedAdmin: testEnv.authenticatedContext('admin_malformed', {
      email: 'malformed@eligibleiq.in',
      email_verified: true,
    }),
    orgOwner: testEnv.authenticatedContext('org_owner_1', {
      email: 'owner@acme.edu',
      email_verified: true,
    }),
    orgAdmin: testEnv.authenticatedContext('org_admin_1', {
      email: 'orgadmin@acme.edu',
      email_verified: true,
    }),
    orgManager: testEnv.authenticatedContext('org_mgr_1', {
      email: 'mgr@acme.edu',
      email_verified: true,
    }),
    orgAnalyst: testEnv.authenticatedContext('org_analyst_1', {
      email: 'analyst@acme.edu',
      email_verified: true,
    }),
    orgViewer: testEnv.authenticatedContext('org_viewer_1', {
      email: 'viewer@acme.edu',
      email_verified: true,
    }),
    revokedOrgMember: testEnv.authenticatedContext('org_revoked_1', {
      email: 'revoked@acme.edu',
      email_verified: true,
    }),
    unrelatedOrgMember: testEnv.authenticatedContext('org_other_1', {
      email: 'owner@otherorg.edu',
      email_verified: true,
    }),
    conflictingMemberUid: testEnv.authenticatedContext('org_conflict_1', {
      email: 'conflict@acme.edu',
      email_verified: true,
    }),
    orphanMember: testEnv.authenticatedContext('org_orphan_1', {
      email: 'orphan@ghost.org',
      email_verified: true,
    }),
    invitedMixedCase: testEnv.authenticatedContext('invited_user_1', {
      email: 'Candidate.One@College.EDU',
      email_verified: true,
    }),
  };
}

function buildValidReportPayload(reporterId, opportunityId) {
  const ts = firebase.firestore.FieldValue.serverTimestamp();
  return {
    reporterId,
    opportunityId,
    opportunityTitle: 'Google Summer Internship 2027',
    reason: 'Broken link',
    details: 'Reported link returned HTTP 404 from portal.',
    status: 'open',
    resolutionNotes: '',
    createdAt: ts,
    updatedAt: ts,
  };
}

async function seedFixtures() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const ts = firebase.firestore.Timestamp.fromDate(new Date('2026-12-01T10:00:00.000Z'));

    // 1. Authoritative Admin Role Registry (/admins/{uid})
    await db.doc('admins/admin_super').set({
      uid: 'admin_super',
      email: 'super.admin@eligibleiq.in',
      displayName: 'Super Admin',
      role: 'super_admin',
      status: 'active',
      assignedByUid: 'system',
      assignedByEmail: 'system@eligibleiq.in',
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    await db.doc('admins/admin_platform').set({
      uid: 'admin_platform',
      email: 'platform.admin@eligibleiq.in',
      displayName: 'Platform Admin',
      role: 'admin',
      status: 'active',
      assignedByUid: 'admin_super',
      assignedByEmail: 'super.admin@eligibleiq.in',
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    await db.doc('admins/admin_mod').set({
      uid: 'admin_mod',
      email: 'mod@eligibleiq.in',
      displayName: 'Moderator',
      role: 'moderator',
      status: 'active',
      assignedByUid: 'admin_super',
      assignedByEmail: 'super.admin@eligibleiq.in',
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    await db.doc('admins/admin_viewer').set({
      uid: 'admin_viewer',
      email: 'viewer@eligibleiq.in',
      displayName: 'Admin Viewer',
      role: 'viewer',
      status: 'active',
      assignedByUid: 'admin_super',
      assignedByEmail: 'super.admin@eligibleiq.in',
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    await db.doc('admins/admin_revoked').set({
      uid: 'admin_revoked',
      email: 'revoked.admin@eligibleiq.in',
      displayName: 'Revoked Admin',
      role: 'super_admin',
      status: 'revoked',
      assignedByUid: 'admin_super',
      assignedByEmail: 'super.admin@eligibleiq.in',
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    await db.doc('admins/admin_mismatch').set({
      uid: 'someone_else',
      email: 'mismatch@eligibleiq.in',
      role: 'super_admin',
      status: 'active',
    });
    await db.doc('admins/admin_malformed').set({
      uid: 'admin_malformed',
      email: 'malformed@eligibleiq.in',
      role: 'godmode',
      status: 'active',
    });

    // 2. Opportunities
    const baseOpp = {
      title: 'Google Summer Internship 2027',
      organization: 'Google',
      category: 'Internships',
      classification: 'Internship',
      summary: 'Official software engineering summer internship for verified Indian university students.',
      location: 'Bengaluru',
      workMode: 'Hybrid',
      compensation: 'INR 1,10,000 / month',
      compensationType: 'Stipend',
      deadline: '2027-02-15',
      deadlineType: 'Officially announced',
      eligibleStages: ['Third Year'],
      eligibleDegrees: ['B.Tech'],
      eligibleBatches: [2027],
      maxExperienceMonths: 12,
      requiredSkills: ['TypeScript'],
      requiredExam: 'None',
      officialUrl: 'https://careers.google.com',
      sourceType: 'Official source',
      sourceName: 'Google Careers',
      lastChecked: '2026-12-01 Verified',
      createdBy: 'admin_super',
      createdAt: ts,
      updatedAt: ts,
    };

    await db.doc('opportunities/opp_published').set({ ...baseOpp, status: 'published', verificationStatus: 'officially_verified' });
    await db.doc('opportunities/opp_pending').set({ ...baseOpp, status: 'pending_review', createdBy: 'student_a' });
    await db.doc('opportunities/opp_draft').set({ ...baseOpp, status: 'draft' });
    await db.doc('opportunities/opp_expired').set({ ...baseOpp, status: 'expired' });
    await db.doc('opportunities/opp_demo').set({ ...baseOpp, status: 'published', isDemoData: true });
    await db.doc('opportunities/opp_rejected').set({ ...baseOpp, status: 'published', verificationStatus: 'rejected' });

    // 2b. Allowlisted Public Opportunity Projections (/publicOpportunities/{id})
    const basePublicOpp = {
      title: 'Google Summer Internship 2027',
      organization: 'Google',
      category: 'Internships',
      classification: 'Internship',
      summary: 'Official software engineering summer internship for verified Indian university students.',
      location: 'Bengaluru',
      workMode: 'Hybrid',
      compensation: 'INR 1,10,000 / month',
      compensationType: 'Stipend',
      deadline: '2027-02-15',
      deadlineType: 'Officially announced',
      eligibleStages: ['Third Year'],
      eligibleDegrees: ['B.Tech'],
      eligibleBatches: [2027],
      maxExperienceMonths: 12,
      requiredSkills: ['TypeScript'],
      requiredExam: 'None',
      officialUrl: 'https://careers.google.com',
      sourceType: 'Official source',
      sourceName: 'Google Careers',
      lastChecked: '2026-12-01T10:00:00.000Z',
      lastVerifiedAt: '2026-12-01T10:00:00.000Z',
      status: 'published',
      verificationStatus: 'officially_verified',
    };
    await db.doc('publicOpportunities/pub_verified').set(basePublicOpp);
    await db.doc('publicOpportunities/pub_third_party').set({
      ...basePublicOpp,
      verificationStatus: 'verified_third_party',
    });
    await db.doc('publicOpportunities/pub_demo').set({
      ...basePublicOpp,
      isDemoData: true,
    });
    await db.doc('publicOpportunities/pub_unverified').set({
      ...basePublicOpp,
      verificationStatus: 'community_unverified',
    });
    await db.doc('publicOpportunities/pub_rejected').set({
      ...basePublicOpp,
      verificationStatus: 'rejected',
    });
    await db.doc('publicOpportunities/pub_quarantined').set({
      ...basePublicOpp,
      quarantinedForReview: true,
    });
    await db.doc('publicOpportunities/pub_draft').set({
      ...basePublicOpp,
      status: 'pending_review',
    });

    // 3. Reports
    await db.doc('reports/rep_open').set({
      reporterId: 'student_a',
      opportunityId: 'opp_published',
      opportunityTitle: 'Google Summer Internship 2027',
      reason: 'Broken link',
      details: 'Official redirect returned 404 briefly.',
      status: 'open',
      resolutionNotes: '',
      createdAt: ts,
      updatedAt: ts,
    });
    await db.doc('reports/rep_resolved').set({
      reporterId: 'student_b',
      opportunityId: 'opp_published',
      opportunityTitle: 'Google Summer Internship 2027',
      reason: 'Wrong deadline',
      details: 'Old deadline was posted.',
      status: 'resolved',
      resolutionNotes: 'Updated deadline.',
      createdAt: ts,
      updatedAt: ts,
    });

    // 4. Student collections
    await db.doc('users/student_a').set({ uid: 'student_a', email: 'student.a@iitb.ac.in', displayName: 'Student A', updatedAt: ts });
    await db.doc('users/student_b').set({ uid: 'student_b', email: 'student.b@iitd.ac.in', displayName: 'Student B', updatedAt: ts });
    await db.doc('users/student_unverified').set({ uid: 'student_unverified', email: 'unverified@iitb.ac.in', displayName: 'Unverified', updatedAt: ts });

    await db.doc('users/student_a/applications/app-opp_published').set({ opportunityId: 'opp_published', stage: 'Saved' });
    await db.doc('users/student_b/applications/app-opp_published').set({ userId: 'student_b', opportunityId: 'opp_published', stage: 'Applied' });
    await db.doc('users/student_a/applications/legacy_foreign').set({ userId: 'student_b', opportunityId: 'opp_published', stage: 'Saved' });

    await db.doc('studentPrivateState/student_a').set({ uid: 'student_a', savedCollections: [{ id: 'col_1', name: 'Core' }], personalReminders: [] });
    await db.doc('studentPrivateState/student_b').set({ uid: 'student_b', savedCollections: [{ id: 'col_b', name: 'B List' }], personalReminders: [] });

    await db.doc('applications/student_a_opp_published').set({
      userId: 'student_a',
      opportunityId: 'opp_published',
      opportunityTitle: 'Google Summer Internship 2027',
      organization: 'Google',
      category: 'Internships',
      deadline: '2027-02-15',
      officialUrl: 'https://careers.google.com',
      stage: 'Saved',
      notes: '',
      reminderDate: '',
      createdAt: ts,
      updatedAt: ts,
    });
    await db.doc('applications/student_b_opp_published').set({
      userId: 'student_b',
      opportunityId: 'opp_published',
      opportunityTitle: 'Google Summer Internship 2027',
      organization: 'Google',
      category: 'Internships',
      deadline: '2027-02-15',
      officialUrl: 'https://careers.google.com',
      stage: 'Applied',
      notes: '',
      reminderDate: '',
      createdAt: ts,
      updatedAt: ts,
    });

    await db.doc('studentApplicationDetails/student_a_opp_published').set({
      userId: 'student_a',
      opportunityId: 'opp_published',
      deleted: true,
      deletedAtMs: 1700000000000,
    });
    await db.doc('studentApplicationDetails/student_b_opp_published').set({
      userId: 'student_b',
      opportunityId: 'opp_published',
      deleted: false,
    });

    // 5. Organizations, Public Projections, Memberships, Invitations, Verification Docs, Campaigns, Submissions, Org Audit
    await db.doc('organizations/org_1').set({
      id: 'org_1',
      displayName: 'Acme University',
      organizationStatus: 'Verified',
      verificationStatus: 'Verified',
      officialContactEmail: 'owner@acme.edu',
    });
    await db.doc('organizations/org_2').set({
      id: 'org_2',
      displayName: 'Other Org',
      organizationStatus: 'Verified',
      verificationStatus: 'Verified',
      officialContactEmail: 'owner@otherorg.edu',
    });

    await db.doc('organizationPublicProfiles/org_public_verified').set({
      id: 'org_public_verified',
      displayName: 'Acme University',
      status: 'Verified',
      organizationStatus: 'Verified',
      verificationStatus: 'Verified',
    });
    await db.doc('organizationPublicProfiles/org_public_unverified').set({
      id: 'org_public_unverified',
      displayName: 'Draft Org',
      status: 'Pending Verification',
      verificationStatus: 'Pending Verification',
    });

    const orgMemberships = [
      ['org_1_org_owner_1', 'org_1', 'org_owner_1', 'organization_owner', 'active'],
      ['org_1_org_admin_1', 'org_1', 'org_admin_1', 'organization_admin', 'active'],
      ['org_1_org_mgr_1', 'org_1', 'org_mgr_1', 'opportunity_manager', 'active'],
      ['org_1_org_analyst_1', 'org_1', 'org_analyst_1', 'analyst', 'active'],
      ['org_1_org_viewer_1', 'org_1', 'org_viewer_1', 'viewer', 'active'],
      ['org_1_org_revoked_1', 'org_1', 'org_revoked_1', 'organization_admin', 'revoked'],
      ['org_2_org_other_1', 'org_2', 'org_other_1', 'organization_owner', 'active'],
      ['org_missing_org_orphan_1', 'org_missing', 'org_orphan_1', 'organization_owner', 'active'],
    ];
    for (const [id, organizationId, uid, role, status] of orgMemberships) {
      await db.doc(`organizationMemberships/${id}`).set({ id, organizationId, uid, userId: uid, role, status });
    }
    await db.doc('organizationMemberships/org_1_org_conflict_1').set({
      id: 'org_1_org_conflict_1',
      organizationId: 'org_1',
      uid: 'org_conflict_1',
      userId: 'other_uid',
      role: 'organization_owner',
      status: 'active',
    });
    await db.doc('organizationMemberships/noncanonical_org_1_other').set({
      id: 'noncanonical_org_1_other',
      organizationId: 'org_1',
      uid: 'org_other_1',
      userId: 'org_other_1',
      role: 'organization_owner',
      status: 'active',
    });

    await db.doc('organizationInvitations/inv_1').set({
      id: 'inv_1',
      organizationId: 'org_1',
      invitedEmail: 'candidate.one@college.edu',
      status: 'pending',
      role: 'opportunity_manager',
    });
    await db.doc('organizationInvitations/inv_revoked').set({
      id: 'inv_revoked',
      organizationId: 'org_1',
      invitedEmail: 'candidate.one@college.edu',
      status: 'revoked',
      role: 'opportunity_manager',
    });
    await db.doc('organizationInvitations/inv_other').set({
      id: 'inv_other',
      organizationId: 'org_2',
      invitedEmail: 'other@college.edu',
      status: 'pending',
      role: 'viewer',
    });

    await db.doc('organizationVerificationDocs/vdoc_1').set({
      id: 'vdoc_1',
      organizationId: 'org_1',
      authorityProofSummary: 'Registrar letter',
    });
    await db.doc('campaigns/camp_1').set({ id: 'camp_1', organizationId: 'org_1', title: 'Spring Drive' });
    await db.doc('organizationOpportunitySubmissions/sub_1').set({ id: 'sub_1', organizationId: 'org_1', title: 'Acme Lab Role' });
    await db.doc('organizationAuditEvents/oaud_1').set({ id: 'oaud_1', organizationId: 'org_1', action: 'ORG_UPDATED' });

    // 6. Protected governance, analytics, outbox, workers, deletion jobs
    await db.doc('adminAuditLogs/audit_1').set({ id: 'audit_1', actorUid: 'admin_super', action: 'ROLE_ASSIGNED' });
    await db.doc('sources/src_1').set({ id: 'src_1', name: 'AICTE Portal', status: 'active' });
    await db.doc('analyticsEvents/evt_1').set({ id: 'evt_1', eventType: 'opportunity_impression', canonicalOrganizationId: 'org_1' });
    await db.doc('analyticsAggregates/agg_1').set({ id: 'agg_1', organizationId: 'org_1', impressions: 42 });
    await db.doc('notificationOutbox/out_1').set({ id: 'out_1', recipientUid: 'student_a', recipientEmail: 'student.a@iitb.ac.in', status: 'sent' });
    await db.doc('workerRuns/run_1').set({ id: 'run_1', jobName: 'freshness-sweep', status: 'completed' });
    await db.doc('accountDeletionJobs/del_student_a').set({ deletionJobId: 'del_student_a', targetUid: 'student_a', overallStatus: 'completed' });
    await db.doc('accountDeletionJobs/del_student_b').set({ deletionJobId: 'del_student_b', targetUid: 'student_b', overallStatus: 'completed' });
    await db.doc('ingestionCheckpoints/src_1').set({ sourceId: 'src_1', consecutiveFailures: 0, updatedAt: '2026-12-01T10:00:00.000Z' });
    await db.doc('ingestionRuns/ing_run_1').set({ id: 'ing_run_1', triggeredBy: 'cron-worker', triggerType: 'scheduled_worker', startedAt: '2026-12-01T10:00:00.000Z', completedAt: '2026-12-01T10:01:00.000Z' });
    await db.doc('ingestionRawRecords/ing_raw_1').set({ ingestionIdentityId: 'ing_raw_1', sourceId: 'src_1', contentHashSha256: 'abc123', extractionValidationStatus: 'valid' });
    await db.doc('ingestionStagingItems/stg_raw_1').set({ id: 'stg_raw_1', ingestionIdentityId: 'ing_raw_1', proposalKind: 'new_discovery', status: 'pending_review', sourceId: 'src_1' });
    await db.doc('workerItemIdempotency/item_1').set({ id: 'item_1', jobName: 'stale_listing_identification', windowKey: '2026-12-09T10', itemId: 'opp_1', status: 'succeeded' });
    await db.doc('workerDeadLetters/dlq_1').set({ deadLetterId: 'dlq_1', jobName: 'stale_listing_identification', windowKey: '2026-12-09T10', failedItemId: 'opp_2', errorReason: 'timeout' });
    await db.doc('workerCheckpoints/stale_listing_identification').set({ jobName: 'stale_listing_identification', lastWindowKey: '2026-12-09T10', cursor: 'opp_1' });
    await db.doc('moderationEscalationTasks/mod_1').set({ taskId: 'mod_1', opportunityId: 'opp_1', reason: 'stale_verification', severity: 'high' });
  });
}

describe('Prompt 01B.05B — Live Firebase Firestore Security Rules Emulator Suite', () => {
  before(async () => {
    const { host, port } = parseHostPort();

    // Verify isolated demo project + repository rules + named database config alignment
    const firestoreConfig = Array.isArray(FIREBASE_JSON.firestore)
      ? FIREBASE_JSON.firestore[0]
      : FIREBASE_JSON.firestore;
    assert.ok(DEMO_PROJECT_ID.startsWith('demo-'));
    assert.notEqual(DEMO_PROJECT_ID, APPLET_CONFIG.projectId);
    assert.equal(firestoreConfig?.rules, 'firestore.rules');
    assert.equal(firestoreConfig?.indexes, 'firestore.indexes.json');
    assert.equal(firestoreConfig?.database, APPLET_CONFIG.firestoreDatabaseId);
    assert.equal(APPLET_CONFIG.firestoreDatabaseId, 'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11');
    assert.ok(RULES_TEXT.includes('match /databases/{database}/documents'));

    testEnv = await initializeTestEnvironment({
      projectId: DEMO_PROJECT_ID,
      firestore: {
        rules: RULES_TEXT,
        host,
        port,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedFixtures();
  });

  after(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  describe('1. Public access, guest isolation & default-deny', () => {
    it('denies guests and students direct reads/writes on raw /opportunities while permitting verified /publicOpportunities reads and blocking unverified/demo/quarantined/draft projections', async () => {
      const { guest, studentA } = contexts();
      const guestDb = guest.firestore();
      const studentDb = studentA.firestore();

      // Raw /opportunities is strictly admin-read-only and server-write-only
      await assertFails(guestDb.doc('opportunities/opp_published').get());
      await assertFails(guestDb.collection('opportunities').where('status', '==', 'published').get());
      await assertFails(guestDb.collection('opportunities').get());
      await assertFails(guestDb.doc('opportunities/opp_pending').get());
      await assertFails(guestDb.doc('opportunities/opp_draft').get());
      await assertFails(guestDb.doc('opportunities/opp_expired').get());
      await assertFails(guestDb.doc('opportunities/opp_demo').get());
      await assertFails(guestDb.doc('opportunities/opp_rejected').get());

      await assertFails(studentDb.doc('opportunities/opp_published').get());
      await assertFails(studentDb.doc('opportunities/opp_pending').get());
      await assertFails(studentDb.collection('opportunities').where('status', '==', 'published').get());
      await assertFails(studentDb.doc('opportunities/opp_student_forged').set({ title: 'Bypass', status: 'pending_review' }));

      // Allowlisted /publicOpportunities projection permits verified published reads only
      await assertSucceeds(guestDb.doc('publicOpportunities/pub_verified').get());
      await assertSucceeds(guestDb.doc('publicOpportunities/pub_third_party').get());
      await assertSucceeds(studentDb.doc('publicOpportunities/pub_verified').get());
      await assertSucceeds(
        guestDb
          .collection('publicOpportunities')
          .where('status', '==', 'published')
          .where('verificationStatus', 'in', ['officially_verified', 'verified_third_party'])
          .get()
      );

      // Demo, unverified, rejected, quarantined, draft, and unfiltered public projection queries are blocked
      await assertFails(guestDb.doc('publicOpportunities/pub_demo').get());
      await assertFails(guestDb.doc('publicOpportunities/pub_unverified').get());
      await assertFails(guestDb.doc('publicOpportunities/pub_rejected').get());
      await assertFails(guestDb.doc('publicOpportunities/pub_quarantined').get());
      await assertFails(guestDb.doc('publicOpportunities/pub_draft').get());
      await assertFails(guestDb.collection('publicOpportunities').get());
      await assertFails(guestDb.collection('publicOpportunities').where('status', '==', 'published').get());

      // Client writes to /publicOpportunities are unconditionally blocked
      await assertFails(guestDb.doc('publicOpportunities/pub_forged').set({ status: 'published', verificationStatus: 'officially_verified' }));
      await assertFails(studentDb.doc('publicOpportunities/pub_verified').update({ title: 'Tampered' }));
      await assertFails(studentDb.doc('publicOpportunities/pub_verified').delete());
    });

    it('restricts guests to Verified organizationPublicProfiles and blocks private organizations and unknown collections', async () => {
      const { guest, studentA } = contexts();
      const guestDb = guest.firestore();
      const studentDb = studentA.firestore();

      await assertSucceeds(guestDb.doc('organizationPublicProfiles/org_public_verified').get());
      await assertSucceeds(
        guestDb
          .collection('organizationPublicProfiles')
          .where('status', '==', 'Verified')
          .where('verificationStatus', '==', 'Verified')
          .get()
      );

      await assertFails(guestDb.doc('organizationPublicProfiles/org_public_unverified').get());
      await assertFails(guestDb.collection('organizationPublicProfiles').get());
      await assertFails(guestDb.doc('organizations/org_1').get());
      await assertFails(guestDb.collection('organizations').get());

      await assertFails(guestDb.doc('unknownCollection/doc_1').get());
      await assertFails(guestDb.collection('unknownCollection').get());
      await assertFails(guestDb.doc('unknownCollection/doc_1').set({ foo: 'bar' }));
      await assertFails(studentDb.doc('users/student_a/unknownSub/doc_1').get());
      await assertFails(studentDb.doc('users/student_a/unknownSub/doc_1').set({ foo: 'bar' }));
      await assertFails(studentDb.doc('organizations/org_1/privateSub/doc_1').get());
    });
  });

  describe('2. Student ownership, email_verified gate & zero direct client writes', () => {
    it('enforces owner-only reads and blocks cross-student, unverified, and admin reads on private tracker/Passport domains', async () => {
      const c = contexts();
      const studentADb = c.studentA.firestore();
      const studentBDb = c.studentB.firestore();
      const unverifiedDb = c.unverifiedStudent.firestore();
      const superAdminDb = c.superAdmin.firestore();
      const modDb = c.moderator.firestore();
      const viewerDb = c.viewer.firestore();

      // Owner-authorized reads
      await assertSucceeds(studentADb.doc('users/student_a').get());
      await assertSucceeds(studentADb.doc('studentPrivateState/student_a').get());
      await assertSucceeds(studentADb.doc('applications/student_a_opp_published').get());
      await assertSucceeds(studentADb.collection('applications').where('userId', '==', 'student_a').get());
      await assertSucceeds(studentADb.doc('studentApplicationDetails/student_a_opp_published').get());
      await assertSucceeds(studentADb.collection('studentApplicationDetails').where('userId', '==', 'student_a').get());
      await assertSucceeds(studentADb.doc('users/student_a/applications/app-opp_published').get());

      // Legacy collection query cannot bypass userId isolation if a foreign doc exists
      await assertFails(studentADb.collection('users/student_a/applications').get());
      await assertFails(studentADb.doc('users/student_a/applications/legacy_foreign').get());
      // Unfiltered queries cannot prove ownership even when today's documents are all owned.
      await assertFails(studentBDb.collection('users/student_b/applications').get());
      await assertSucceeds(studentBDb.collection('users/student_b/applications').where('userId', '==', 'student_b').get());
      await assertSucceeds(studentBDb.doc('users/student_b/applications/app-opp_published').get());
      await assertSucceeds(studentADb.collection('users/student_a/applications').where('userId', '==', 'student_a').get());
      await assertFails(studentADb.collection('users/student_a/applications').where('userId', '==', 'student_b').get());
      await assertFails(studentADb.collection('users/student_b/applications').where('userId', '==', 'student_b').get());

      // Student A cannot read Student B
      await assertFails(studentADb.doc('users/student_b').get());
      await assertFails(studentADb.doc('studentPrivateState/student_b').get());
      await assertFails(studentADb.doc('applications/student_b_opp_published').get());
      await assertFails(studentADb.collection('applications').get());
      await assertFails(studentADb.collection('applications').where('userId', '==', 'student_b').get());
      await assertFails(studentADb.doc('studentApplicationDetails/student_b_opp_published').get());
      await assertFails(studentADb.doc('users/student_b/applications/app-opp_published').get());

      // Unverified student denied even own private collections
      await assertFails(unverifiedDb.doc('users/student_unverified').get());
      await assertFails(unverifiedDb.doc('studentPrivateState/student_unverified').get());
      await assertFails(unverifiedDb.collection('applications').where('userId', '==', 'student_unverified').get());

      // Admin privacy checks
      await assertSucceeds(superAdminDb.doc('users/student_b').get());
      await assertFails(superAdminDb.collection('users').get());
      await assertFails(modDb.doc('users/student_b').get());
      await assertFails(viewerDb.doc('users/student_b').get());
      await assertFails(superAdminDb.doc('studentPrivateState/student_a').get());
      await assertFails(superAdminDb.doc('applications/student_a_opp_published').get());
      await assertFails(superAdminDb.doc('studentApplicationDetails/student_a_opp_published').get());
      await assertFails(superAdminDb.doc('users/student_a/applications/app-opp_published').get());
    });

    it('denies all direct client writes on student profile, Passport, applications, tombstones, and legacy applications', async () => {
      const c = contexts();
      const studentADb = c.studentA.firestore();
      const superAdminDb = c.superAdmin.firestore();

      await assertFails(studentADb.doc('users/student_a').set({ uid: 'student_a', isAdmin: true }));
      await assertFails(studentADb.doc('users/student_a').update({ displayName: 'Tampered' }));
      await assertFails(studentADb.doc('users/student_a').delete());

      await assertFails(studentADb.doc('studentPrivateState/student_a').set({ uid: 'student_a', savedCollections: [] }));
      await assertFails(studentADb.doc('studentPrivateState/student_a').update({ personalReminders: [{ id: 'forged' }] }));
      await assertFails(studentADb.doc('studentPrivateState/student_a').delete());

      await assertFails(studentADb.doc('applications/app_forged').set({ userId: 'student_b', opportunityId: 'opp_published' }));
      await assertFails(studentADb.doc('applications/student_a_opp_published').update({ userId: 'student_b', stage: 'Selected' }));
      await assertFails(studentADb.doc('applications/student_a_opp_published').delete());

      await assertFails(studentADb.doc('studentApplicationDetails/student_a_opp_published').update({ deleted: false }));
      await assertFails(studentADb.doc('studentApplicationDetails/student_a_opp_published').delete());

      await assertFails(studentADb.doc('users/student_a/applications/app-opp_published').set({ stage: 'Selected' }));
      await assertFails(studentADb.doc('users/student_a/applications/app-opp_published').delete());

      // Even Super Admin cannot mutate student documents directly via client SDK
      await assertFails(superAdminDb.doc('users/student_a').update({ displayName: 'AdminBypass' }));
      await assertFails(superAdminDb.doc('applications/student_a_opp_published').delete());
    });
  });

  describe('3. Admin RBAC, forged claims, malformed records & organization tenant isolation', () => {
    it('enforces hierarchical admin permissions and rejects revoked, custom-claim-forged, UID-mismatched, and malformed admin records', async () => {
      const c = contexts();
      const superDb = c.superAdmin.firestore();
      const adminDb = c.admin.firestore();
      const modDb = c.moderator.firestore();
      const viewerDb = c.viewer.firestore();
      const revokedDb = c.revokedAdmin.firestore();
      const forgedDb = c.forgedClaimsUser.firestore();
      const mismatchDb = c.mismatchedAdminUid.firestore();
      const malformedDb = c.malformedAdmin.firestore();
      const studentADb = c.studentA.firestore();

      // Registry reads & mutation denials
      await assertSucceeds(superDb.doc('admins/admin_platform').get());
      await assertSucceeds(adminDb.collection('admins').get());
      await assertFails(modDb.doc('admins/admin_super').get());
      await assertFails(modDb.collection('admins').get());
      await assertFails(viewerDb.doc('admins/admin_super').get());
      await assertFails(superDb.doc('admins/student_a').set({ uid: 'student_a', role: 'admin', status: 'active' }));
      await assertFails(superDb.doc('admins/admin_platform').delete());

      // Revoked, forged claims, UID mismatch, malformed role all rejected
      await assertFails(revokedDb.collection('adminAuditLogs').get());
      await assertFails(revokedDb.doc('organizations/org_1').get());
      await assertFails(forgedDb.collection('adminAuditLogs').get());
      await assertFails(forgedDb.doc('opportunities/opp_pending').get());
      await assertFails(mismatchDb.doc('admins/admin_mismatch').get());
      await assertFails(mismatchDb.collection('adminAuditLogs').get());
      await assertFails(malformedDb.collection('adminAuditLogs').get());

      // Admin read-only access to raw /opportunities; all direct client writes on /opportunities and /publicOpportunities denied
      await assertSucceeds(superDb.doc('opportunities/opp_pending').get());
      await assertSucceeds(adminDb.collection('opportunities').get());
      await assertSucceeds(modDb.doc('opportunities/opp_draft').get());
      await assertSucceeds(viewerDb.doc('opportunities/opp_pending').get());
      await assertFails(revokedDb.doc('opportunities/opp_published').get());
      await assertFails(forgedDb.doc('opportunities/opp_published').get());

      await assertFails(superDb.doc('opportunities/opp_new_super').set({ title: 'Direct Write', status: 'published' }));
      await assertFails(adminDb.doc('opportunities/opp_pending').update({ status: 'published' }));
      await assertFails(modDb.doc('opportunities/opp_pending').update({ status: 'expired' }));
      await assertFails(viewerDb.doc('opportunities/opp_pending').update({ status: 'expired' }));
      await assertFails(superDb.doc('opportunities/opp_pending').delete());
      await assertFails(adminDb.doc('opportunities/opp_pending').delete());
      await assertFails(superDb.doc('publicOpportunities/pub_verified').update({ title: 'Direct Projection Write' }));
      await assertFails(superDb.doc('publicOpportunities/pub_verified').delete());

      // Reports creation reference check & terminal state lock
      await assertSucceeds(studentADb.doc('reports/rep_new_valid').set(buildValidReportPayload('student_a', 'opp_published')));
      await assertFails(studentADb.doc('reports/rep_new_orphan').set(buildValidReportPayload('student_a', 'non_existent_opp_999')));
      await assertSucceeds(modDb.doc('reports/rep_open').update({
        status: 'resolved',
        resolutionNotes: 'Fixed',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      }));
      await assertFails(superDb.doc('reports/rep_resolved').update({
        status: 'open',
        resolutionNotes: 'Reopened',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      }));
    });

    it('enforces canonical organization membership IDs, UID consistency, parent org existence, role boundaries, invitations, and tenant isolation', async () => {
      const c = contexts();
      const ownerDb = c.orgOwner.firestore();
      const adminDb = c.orgAdmin.firestore();
      const mgrDb = c.orgManager.firestore();
      const analystDb = c.orgAnalyst.firestore();
      const viewerDb = c.orgViewer.firestore();
      const revokedDb = c.revokedOrgMember.firestore();
      const otherDb = c.unrelatedOrgMember.firestore();
      const conflictDb = c.conflictingMemberUid.firestore();
      const orphanDb = c.orphanMember.firestore();
      const invitedDb = c.invitedMixedCase.firestore();

      // Authorized org member reads
      await assertSucceeds(ownerDb.doc('organizations/org_1').get());
      await assertSucceeds(mgrDb.doc('organizations/org_1').get());
      await assertSucceeds(analystDb.doc('organizations/org_1').get());
      await assertSucceeds(viewerDb.doc('organizations/org_1').get());

      // Cross-tenant & invalid membership denials
      await assertFails(otherDb.doc('organizations/org_1').get());
      await assertFails(revokedDb.doc('organizations/org_1').get());
      await assertFails(conflictDb.doc('organizations/org_1').get());
      await assertFails(orphanDb.doc('organizationMemberships/org_missing_org_orphan_1').get());
      await assertFails(otherDb.doc('organizationMemberships/noncanonical_org_1_other').get());

      // Role-specific boundaries inside org_1
      await assertSucceeds(ownerDb.doc('organizationVerificationDocs/vdoc_1').get());
      await assertSucceeds(adminDb.doc('organizationVerificationDocs/vdoc_1').get());
      await assertFails(mgrDb.doc('organizationVerificationDocs/vdoc_1').get());
      await assertFails(analystDb.doc('organizationVerificationDocs/vdoc_1').get());
      await assertFails(viewerDb.doc('organizationVerificationDocs/vdoc_1').get());

      await assertSucceeds(ownerDb.doc('organizationAuditEvents/oaud_1').get());
      await assertFails(mgrDb.doc('organizationAuditEvents/oaud_1').get());
      await assertFails(analystDb.doc('organizationAuditEvents/oaud_1').get());

      await assertSucceeds(analystDb.doc('analyticsAggregates/agg_1').get());
      await assertFails(viewerDb.doc('analyticsAggregates/agg_1').get());

      // Invitations: case-insensitive verified recipient + non-revoked only; org owner/admin only
      await assertSucceeds(invitedDb.doc('organizationInvitations/inv_1').get());
      await assertFails(invitedDb.doc('organizationInvitations/inv_revoked').get());
      await assertFails(invitedDb.doc('organizationInvitations/inv_other').get());
      await assertFails(mgrDb.doc('organizationInvitations/inv_1').get());
      await assertSucceeds(adminDb.doc('organizationInvitations/inv_1').get());

      // Client mutations on org collections blocked
      await assertFails(ownerDb.doc('organizationMemberships/org_1_org_owner_1').update({ role: 'organization_owner' }));
      await assertFails(ownerDb.doc('organizationMemberships/org_1_student_a').set({
        id: 'org_1_student_a',
        organizationId: 'org_1',
        uid: 'student_a',
        userId: 'student_a',
        role: 'organization_admin',
        status: 'active',
      }));
      await assertFails(ownerDb.doc('organizations/org_1').update({ organizationStatus: 'Verified' }));
    });
  });

  describe('4. All 13 protected collections read & write enforcement', () => {
    it('verifies permitted reads, denied unauthorized reads, and denied client writes across every protected collection', async () => {
      const c = contexts();
      const guestDb = c.guest.firestore();
      const studentADb = c.studentA.firestore();
      const studentBDb = c.studentB.firestore();
      const superDb = c.superAdmin.firestore();
      const adminDb = c.admin.firestore();
      const viewerDb = c.viewer.firestore();
      const orgOwnerDb = c.orgOwner.firestore();
      const otherOrgDb = c.unrelatedOrgMember.firestore();

      // 1. adminAuditLogs
      await assertSucceeds(viewerDb.doc('adminAuditLogs/audit_1').get());
      await assertFails(studentADb.doc('adminAuditLogs/audit_1').get());
      await assertFails(superDb.doc('adminAuditLogs/forged').set({ actorUid: 'admin_super' }));
      await assertFails(superDb.doc('adminAuditLogs/audit_1').delete());

      // 2. organizationAuditEvents
      await assertSucceeds(orgOwnerDb.doc('organizationAuditEvents/oaud_1').get());
      await assertFails(otherOrgDb.doc('organizationAuditEvents/oaud_1').get());
      await assertFails(orgOwnerDb.doc('organizationAuditEvents/forged').set({ organizationId: 'org_1' }));

      // 3. organizationVerificationDocs
      await assertSucceeds(orgOwnerDb.doc('organizationVerificationDocs/vdoc_1').get());
      await assertFails(otherOrgDb.doc('organizationVerificationDocs/vdoc_1').get());
      await assertFails(orgOwnerDb.doc('organizationVerificationDocs/vdoc_1').delete());

      // 4. organizationInvitations
      await assertSucceeds(orgOwnerDb.doc('organizationInvitations/inv_1').get());
      await assertFails(otherOrgDb.doc('organizationInvitations/inv_1').get());
      await assertFails(orgOwnerDb.doc('organizationInvitations/inv_new').set({ organizationId: 'org_1' }));

      // 5. organizationMemberships
      await assertSucceeds(orgOwnerDb.doc('organizationMemberships/org_1_org_admin_1').get());
      await assertFails(otherOrgDb.doc('organizationMemberships/org_1_org_admin_1').get());
      await assertFails(superDb.doc('organizationMemberships/org_1_org_admin_1').update({ status: 'revoked' }));

      // 6. organizationOpportunitySubmissions
      await assertSucceeds(orgOwnerDb.doc('organizationOpportunitySubmissions/sub_1').get());
      await assertFails(otherOrgDb.doc('organizationOpportunitySubmissions/sub_1').get());
      await assertFails(orgOwnerDb.doc('organizationOpportunitySubmissions/sub_1').update({ title: 'Edited' }));

      // 7. campaigns
      await assertSucceeds(orgOwnerDb.doc('campaigns/camp_1').get());
      await assertFails(otherOrgDb.doc('campaigns/camp_1').get());
      await assertFails(orgOwnerDb.doc('campaigns/camp_forged').set({ organizationId: 'org_1' }));

      // 8. sources
      await assertSucceeds(viewerDb.doc('sources/src_1').get());
      await assertFails(studentADb.doc('sources/src_1').get());
      await assertFails(superDb.doc('sources/src_forged').set({ name: 'Rogue' }));

      // 9. analyticsEvents
      await assertSucceeds(viewerDb.doc('analyticsEvents/evt_1').get());
      await assertFails(orgOwnerDb.doc('analyticsEvents/evt_1').get());
      await assertFails(guestDb.doc('analyticsEvents/evt_spam').set({ eventType: 'opportunity_impression', canonicalOrganizationId: 'org_1' }));
      await assertFails(superDb.doc('analyticsEvents/evt_1').delete());

      // 10. analyticsAggregates
      await assertSucceeds(orgOwnerDb.doc('analyticsAggregates/agg_1').get());
      await assertFails(otherOrgDb.doc('analyticsAggregates/agg_1').get());
      await assertFails(superDb.doc('analyticsAggregates/agg_1').set({ organizationId: 'org_1', impressions: 9999 }));

      // 11. notificationOutbox
      await assertSucceeds(viewerDb.doc('notificationOutbox/out_1').get());
      await assertFails(studentADb.doc('notificationOutbox/out_1').get());
      await assertFails(superDb.doc('notificationOutbox/out_forged').set({ recipientUid: 'student_a' }));

      // 12. workerRuns
      await assertSucceeds(viewerDb.doc('workerRuns/run_1').get());
      await assertFails(studentADb.doc('workerRuns/run_1').get());
      await assertFails(superDb.doc('workerRuns/run_forged').set({ status: 'completed' }));

      // 13. accountDeletionJobs
      await assertSucceeds(studentADb.doc('accountDeletionJobs/del_student_a').get());
      await assertSucceeds(superDb.doc('accountDeletionJobs/del_student_a').get());
      await assertSucceeds(superDb.collection('accountDeletionJobs').get());
      await assertFails(studentBDb.doc('accountDeletionJobs/del_student_a').get());
      await assertFails(adminDb.doc('accountDeletionJobs/del_student_a').get());
      await assertFails(studentADb.doc('accountDeletionJobs/del_forged').set({ targetUid: 'student_a', overallStatus: 'completed' }));
      await assertFails(superDb.doc('accountDeletionJobs/del_student_a').delete());

      // 14-17. Private 01B.07B ingestion collections (admin-read-only, guest/student denied, server-write-only)
      for (const [col, docId] of [
        ['ingestionCheckpoints', 'src_1'],
        ['ingestionRuns', 'ing_run_1'],
        ['ingestionRawRecords', 'ing_raw_1'],
        ['ingestionStagingItems', 'stg_raw_1'],
      ]) {
        await assertSucceeds(viewerDb.doc(`${col}/${docId}`).get());
        await assertSucceeds(viewerDb.collection(col).get());
        await assertFails(guestDb.doc(`${col}/${docId}`).get());
        await assertFails(guestDb.collection(col).get());
        await assertFails(studentADb.doc(`${col}/${docId}`).get());
        await assertFails(studentADb.collection(col).get());
        await assertFails(superDb.doc(`${col}/${docId}_forged`).set({ forged: true }));
        await assertFails(superDb.doc(`${col}/${docId}`).delete());
      }

      // 18-21. Private 01B.07C durable worker collections (admin-read-only, guest/student denied, server-write-only)
      for (const [col, docId] of [
        ['workerItemIdempotency', 'item_1'],
        ['workerDeadLetters', 'dlq_1'],
        ['workerCheckpoints', 'stale_listing_identification'],
        ['moderationEscalationTasks', 'mod_1'],
      ]) {
        await assertSucceeds(viewerDb.doc(`${col}/${docId}`).get());
        await assertSucceeds(viewerDb.collection(col).get());
        await assertFails(guestDb.doc(`${col}/${docId}`).get());
        await assertFails(guestDb.collection(col).get());
        await assertFails(studentADb.doc(`${col}/${docId}`).get());
        await assertFails(studentADb.collection(col).get());
        await assertFails(superDb.doc(`${col}/${docId}_forged`).set({ forged: true }));
        await assertFails(superDb.doc(`${col}/${docId}`).delete());
      }
    });
  });
});
