import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import {
  purgeStudentFirestoreRecordsOnDeletion,
  StudentPersistenceError,
} from '@/lib/backend/services/student-persistence';

const ROOT = resolve(import.meta.dir, '../../..');
const RULES_TEXT = readFileSync(resolve(ROOT, 'firestore.rules'), 'utf8');

function extractMatchBlock(pathExpr: string): string {
  const escaped = pathExpr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = RULES_TEXT.match(new RegExp(`match\\s+${escaped}\\s*\\{`));
  if (!match || match.index === undefined) {
    throw new Error(`Missing match block for ${pathExpr}`);
  }
  const openBraceIdx = match.index + match[0].length - 1;
  let depth = 0;
  let endIdx = openBraceIdx + 1;
  for (let i = openBraceIdx; i < RULES_TEXT.length; i += 1) {
    const ch = RULES_TEXT[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        endIdx = i + 1;
        break;
      }
    }
  }
  return RULES_TEXT.slice(match.index, endIdx);
}

function extractHelperNames(rules: string): string[] {
  const names: string[] = [];
  const regex = /^\s*function\s+([a-zA-Z0-9_]+)\s*\(/gm;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(rules)) !== null) {
    names.push(m[1]);
  }
  return names;
}

describe('Prompt 01B.05A — Firestore Security Rules Audit & Authorization Hardening', () => {
  it('enforces rules_version 2 and top-level default-deny catch-all', () => {
    expect(RULES_TEXT).toContain("rules_version = '2';");
    const catchAll = extractMatchBlock('/{document=**}');
    expect(catchAll).toContain('allow read, write: if false;');
  });

  it('contains zero unused security rule helper functions', () => {
    const helperNames = extractHelperNames(RULES_TEXT);
    expect(helperNames.length).toBeGreaterThan(5);
    for (const name of helperNames) {
      const defPattern = new RegExp(`function\\s+${name}\\s*\\(`, 'g');
      const callPattern = new RegExp(`\\b${name}\\s*\\(`, 'g');
      const defMatches = RULES_TEXT.match(defPattern) ?? [];
      const allMatches = RULES_TEXT.match(callPattern) ?? [];
      expect(allMatches.length).toBeGreaterThan(defMatches.length);
    }
  });

  it('aligns admin authorization strictly with UID-based /admins/{uid} role registry and rejects custom claim or email bypasses', () => {
    expect(RULES_TEXT).not.toContain('request.auth.token.admin');
    expect(RULES_TEXT).not.toContain('request.auth.token.role');
    expect(RULES_TEXT).not.toContain('sharshitsingh007@gmail.com');

    expect(RULES_TEXT).toContain(
      '/databases/$(database)/documents/admins/$(request.auth.uid)'
    );
    expect(RULES_TEXT).toContain(
      "data.get('uid', request.auth.uid) == request.auth.uid"
    );
    expect(RULES_TEXT).toContain("data.status == 'active'");

    const adminsBlock = extractMatchBlock('/admins/{adminId}');
    expect(adminsBlock).toContain('isVerifiedUser()');
    expect(adminsBlock).toContain('isValidId(adminId)');
    expect(adminsBlock).toContain('allow list: if canManagePlatform();');
    expect(adminsBlock).toContain('allow create, update, delete: if false;');
  });

  it('enforces canonical organization membership IDs, parent org existence, tenant isolation, and role-specific permissions', () => {
    expect(RULES_TEXT).toContain(
      "$(orgId + '_' + request.auth.uid)"
    );
    expect(RULES_TEXT).toContain(
      '/databases/$(database)/documents/organizations/$(orgId)'
    );
    expect(RULES_TEXT).toContain(
      "data.get('id', orgId + '_' + request.auth.uid) == orgId + '_' + request.auth.uid"
    );
    expect(RULES_TEXT).toContain(
      "data.get('uid', data.get('userId', '')) == request.auth.uid"
    );
    expect(RULES_TEXT).toContain(
      "data.get('userId', request.auth.uid) == request.auth.uid"
    );

    const orgsBlock = extractMatchBlock('/organizations/{orgId}');
    expect(orgsBlock).toContain('isValidId(orgId)');
    expect(orgsBlock).toContain('allow create, update, delete: if false;');

    const membershipsBlock = extractMatchBlock(
      '/organizationMemberships/{membershipId}'
    );
    expect(membershipsBlock).toContain('isValidId(membershipId)');
    expect(membershipsBlock).toContain(
      "membershipId == existing().organizationId + '_' + existing().get('uid', existing().get('userId', ''))"
    );
    expect(membershipsBlock).toContain('allow create, update, delete: if false;');

    const invitesBlock = extractMatchBlock(
      '/organizationInvitations/{inviteId}'
    );
    expect(invitesBlock).toContain('isValidId(inviteId)');
    expect(invitesBlock).toContain(
      'existing().invitedEmail.lower() == request.auth.token.email.lower()'
    );
    expect(invitesBlock).toContain("existing().status != 'revoked'");
    expect(invitesBlock).toContain('allow create, update, delete: if false;');

    const verificationDocsBlock = extractMatchBlock(
      '/organizationVerificationDocs/{docId}'
    );
    expect(verificationDocsBlock).toContain('isValidId(docId)');
    expect(verificationDocsBlock).toContain(
      "hasOrgRoleIn(existing().organizationId, ['organization_owner', 'organization_admin'])"
    );
    expect(verificationDocsBlock).not.toContain('opportunity_manager');
    expect(verificationDocsBlock).not.toContain('campaign_manager');
    expect(verificationDocsBlock).not.toContain("'analyst'");
    expect(verificationDocsBlock).not.toContain("'viewer'");
    expect(verificationDocsBlock).toContain(
      'allow create, update, delete: if false;'
    );

    const orgAuditBlock = extractMatchBlock('/organizationAuditEvents/{eventId}');
    expect(orgAuditBlock).toContain('isValidId(eventId)');
    expect(orgAuditBlock).toContain(
      "hasOrgRoleIn(existing().organizationId, ['organization_owner', 'organization_admin'])"
    );
    expect(orgAuditBlock).toContain('allow create, update, delete: if false;');

    const campaignsBlock = extractMatchBlock('/campaigns/{campaignId}');
    expect(campaignsBlock).toContain('isValidId(campaignId)');
    expect(campaignsBlock).toContain('allow create, update, delete: if false;');

    const submissionsBlock = extractMatchBlock(
      '/organizationOpportunitySubmissions/{submissionId}'
    );
    expect(submissionsBlock).toContain('isValidId(submissionId)');
    expect(submissionsBlock).toContain(
      'allow create, update, delete: if false;'
    );
  });

  it('blocks unauthorized direct client writes across student collections while preserving legacy ownership-safe compatibility', () => {
    const usersBlock = extractMatchBlock('/users/{userId}');
    expect(usersBlock).toContain('isValidId(userId)');
    expect(usersBlock).toContain('allow list, create, update, delete: if false;');

    const legacyAppsBlock = extractMatchBlock(
      '/applications/{legacyAppId}'
    );
    expect(legacyAppsBlock).toContain('isValidId(userId)');
    expect(legacyAppsBlock).toContain('isValidId(legacyAppId)');
    expect(legacyAppsBlock).toContain(
      "(!('userId' in existing()) || existing().userId == request.auth.uid)"
    );
    expect(legacyAppsBlock).toContain('allow create, update, delete: if false;');

    const privateStateBlock = extractMatchBlock('/studentPrivateState/{uid}');
    expect(privateStateBlock).toContain('isValidId(uid)');
    expect(privateStateBlock).toContain(
      'allow list, create, update, delete: if false;'
    );

    const appsBlock = extractMatchBlock('/applications/{applicationId}');
    expect(appsBlock).toContain('isValidId(applicationId)');
    expect(appsBlock).toContain('existing().userId == request.auth.uid');
    expect(appsBlock).toContain('allow create, update, delete: if false;');

    const detailsBlock = extractMatchBlock(
      '/studentApplicationDetails/{detailId}'
    );
    expect(detailsBlock).toContain('isValidId(detailId)');
    expect(detailsBlock).toContain('existing().userId == request.auth.uid');
    expect(detailsBlock).toContain('allow create, update, delete: if false;');
  });

  it('locks down audit logs, sources, raw analytics, aggregates, notification outbox, worker runs, account deletion records, and private ingestion staging/raw collections from client writes', () => {
    for (const pathExpr of [
      '/adminAuditLogs/{eventId}',
      '/sources/{sourceId}',
      '/analyticsEvents/{eventId}',
      '/analyticsAggregates/{aggregateId}',
      '/notificationOutbox/{outboxId}',
      '/workerRuns/{jobExecutionId}',
      '/accountDeletionJobs/{deletionJobId}',
      '/ingestionCheckpoints/{sourceId}',
      '/ingestionRuns/{runId}',
      '/ingestionRawRecords/{recordId}',
      '/ingestionStagingItems/{stagingId}',
      '/workerItemIdempotency/{itemKey}',
      '/workerDeadLetters/{deadLetterId}',
      '/workerCheckpoints/{jobName}',
      '/moderationEscalationTasks/{taskId}',
    ]) {
      const block = extractMatchBlock(pathExpr);
      expect(block).toContain('allow create, update, delete: if false;');
    }

    for (const pathExpr of [
      '/ingestionCheckpoints/{sourceId}',
      '/ingestionRuns/{runId}',
      '/ingestionRawRecords/{recordId}',
      '/ingestionStagingItems/{stagingId}',
      '/workerRuns/{jobExecutionId}',
      '/workerItemIdempotency/{itemKey}',
      '/workerDeadLetters/{deadLetterId}',
      '/workerCheckpoints/{jobName}',
      '/moderationEscalationTasks/{taskId}',
    ]) {
      const block = extractMatchBlock(pathExpr);
      expect(block).toContain('allow get: if isAdmin() && isValidId(');
      expect(block).toContain('allow list: if isAdmin();');
    }

    const outboxBlock = extractMatchBlock('/notificationOutbox/{outboxId}');
    expect(outboxBlock).not.toContain('recipientUid');

    const analyticsAggBlock = extractMatchBlock(
      '/analyticsAggregates/{aggregateId}'
    );
    expect(analyticsAggBlock).not.toContain("'viewer'");
  });

  it('restricts raw /opportunities to admin-read-only server-write-only, limits guest reads to verified /publicOpportunities and verified public org projections', () => {
    const oppBlock = extractMatchBlock('/opportunities/{opportunityId}');
    expect(oppBlock).toContain('allow get: if isValidId(opportunityId) && isAdmin();');
    expect(oppBlock).toContain('allow list: if isAdmin();');
    expect(oppBlock).toContain('allow create, update, delete: if false;');

    const publicOppBlock = extractMatchBlock('/publicOpportunities/{opportunityId}');
    expect(publicOppBlock).toContain('isValidId(opportunityId)');
    expect(publicOppBlock).toContain("existing().status == 'published'");
    expect(publicOppBlock).toContain("existing().get('isDemoData', false) != true");
    expect(publicOppBlock).toContain(
      "existing().get('quarantinedForReview', false) != true"
    );
    expect(publicOppBlock).toContain(
      "['officially_verified', 'verified_third_party']"
    );
    expect(publicOppBlock).toContain('allow create, update, delete: if false;');

    const publicOrgBlock = extractMatchBlock(
      '/organizationPublicProfiles/{orgId}'
    );
    expect(publicOrgBlock).toContain('isValidId(orgId)');
    expect(publicOrgBlock).toContain(
      "existing().get('organizationStatus', existing().get('status', '')) == 'Verified'"
    );
    expect(publicOrgBlock).toContain(
      "existing().verificationStatus == 'Verified'"
    );
    expect(publicOrgBlock).toContain('allow create, update, delete: if false;');
  });

  it('confirms client components no longer execute conflicting direct Firestore writes or raw /opportunities queries', () => {
    const adminWorkspace = readFileSync(
      resolve(ROOT, 'components/AdminDashboardWorkspace.tsx'),
      'utf8'
    );
    expect(adminWorkspace).not.toContain("doc(db, 'adminAuditLogs'");
    expect(adminWorkspace).not.toContain("doc(db, 'opportunities'");
    expect(adminWorkspace).not.toContain("collection(db, 'opportunities')");
    expect(adminWorkspace).toContain("actor.role !== 'viewer'");
    expect(adminWorkspace).toContain('/api/v1/admin/opportunities');

    const settingsWorkspace = readFileSync(
      resolve(ROOT, 'components/SettingsWorkspace.tsx'),
      'utf8'
    );
    expect(settingsWorkspace).not.toContain('deleteDoc(');
    expect(settingsWorkspace).not.toContain("collection(db, 'applications')");
    expect(settingsWorkspace).not.toContain("doc(db, 'users'");
    // While deletion is unavailable, direct students to support without a destructive request.
    expect(settingsWorkspace).not.toContain('/api/v1/users/me/delete');
    expect(settingsWorkspace).toContain('href="/help">Get help with account deletion');

    const firebaseProvider = readFileSync(
      resolve(ROOT, 'components/FirebaseProvider.tsx'),
      'utf8'
    );
    expect(firebaseProvider).not.toContain("doc(db, 'users'");
    expect(firebaseProvider).not.toContain("doc(db, 'applications'");
    expect(firebaseProvider).not.toContain("doc(db, 'studentPrivateState'");
    expect(firebaseProvider).not.toContain("doc(db, 'studentApplicationDetails'");
    expect(firebaseProvider).not.toContain("doc(db, 'opportunities'");
    expect(firebaseProvider).not.toContain("collection(db, 'opportunities')");
    expect(firebaseProvider).toContain('/api/v1/opportunities');
    expect(firebaseProvider).toContain('/api/v1/admin/opportunities');
  });

  it('purgeStudentFirestoreRecordsOnDeletion deletes only the verified owner student docs and rejects unverified actors', async () => {
    const unverified: VerifiedServerIdentity = {
      uid: 'user-a',
      email: 'a@example.com',
      emailVerified: false,
      displayName: 'User A',
      provider: 'firebase',
      authMethod: 'google',
      adminRole: 'none',
      adminPermissions: [],
      issuedAtSec: 1,
      expiresAtSec: 9999999999,
      tokenHash: 'hash',
      roleStorageAvailable: true,
    };

    await expect(
      purgeStudentFirestoreRecordsOnDeletion(unverified, null)
    ).rejects.toBeInstanceOf(StudentPersistenceError);

    const store = new Map<string, Record<string, unknown>>([
      ['users/user-a', { uid: 'user-a' }],
      ['users/user-b', { uid: 'user-b' }],
      ['studentPrivateState/user-a', { uid: 'user-a' }],
      ['studentPrivateState/user-b', { uid: 'user-b' }],
      ['applications/user-a_opp-1', { userId: 'user-a', opportunityId: 'opp-1' }],
      ['applications/user-b_opp-1', { userId: 'user-b', opportunityId: 'opp-1' }],
      ['studentApplicationDetails/user-a_opp-1', { userId: 'user-a' }],
      ['studentApplicationDetails/user-b_opp-1', { userId: 'user-b' }],
      ['users/user-a/applications/app-opp-1', { opportunityId: 'opp-1' }],
      ['users/user-b/applications/app-opp-1', { opportunityId: 'opp-1' }],
    ]);

    const makeSnap = (colPrefix: string, filterFn?: (data: Record<string, unknown>) => boolean) => ({
      docs: Array.from(store.entries())
        .filter(([k, v]) => {
          if (!k.startsWith(colPrefix + '/')) return false;
          const rest = k.slice(colPrefix.length + 1);
          if (rest.includes('/')) return false;
          return filterFn ? filterFn(v) : true;
        })
        .map(([k, v]) => ({
          id: k.split('/').pop()!,
          ref: { path: k },
          data: () => v,
        })),
    });

    const makeCollection = (prefix: string) => ({
      doc: (id: string) => {
        const docPath = `${prefix}/${id}`;
        return {
          path: docPath,
          collection: (sub: string) => makeCollection(`${docPath}/${sub}`),
        };
      },
      where: (field: string, _op: string, value: unknown) => ({
        limit: () => ({
          get: async () => makeSnap(prefix, (d) => d[field] === value),
        }),
      }),
      limit: () => ({
        get: async () => makeSnap(prefix),
      }),
    });

    const mockFirestore = {
      collection: (name: string) => makeCollection(name),
      batch: () => {
        const ops: string[] = [];
        return {
          delete: (ref: { path: string }) => {
            ops.push(ref.path);
          },
          commit: async () => {
            for (const path of ops) {
              store.delete(path);
            }
          },
        };
      },
    } as unknown as Firestore;

    const verifiedUserA: VerifiedServerIdentity = {
      ...unverified,
      emailVerified: true,
    };

    const res = await purgeStudentFirestoreRecordsOnDeletion(
      verifiedUserA,
      mockFirestore
    );
    expect(res.executed).toBe(true);
    expect(res.deletedDocsCount).toBe(5);

    expect(store.has('users/user-a')).toBe(false);
    expect(store.has('studentPrivateState/user-a')).toBe(false);
    expect(store.has('applications/user-a_opp-1')).toBe(false);
    expect(store.has('studentApplicationDetails/user-a_opp-1')).toBe(false);
    expect(store.has('users/user-a/applications/app-opp-1')).toBe(false);

    // User B untouched
    expect(store.has('users/user-b')).toBe(true);
    expect(store.has('studentPrivateState/user-b')).toBe(true);
    expect(store.has('applications/user-b_opp-1')).toBe(true);
    expect(store.has('studentApplicationDetails/user-b_opp-1')).toBe(true);
    expect(store.has('users/user-b/applications/app-opp-1')).toBe(true);
  });
});
