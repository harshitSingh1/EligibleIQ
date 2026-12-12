import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { queryPublicOpportunities } from '@/lib/backend/services/domain-services';
import {
  buildLegacyReconciliationPlan,
  classifyCatalogueRecordForLegacyReconciliation,
  hasRecordedVerificationEvidence,
  isLivePublicRecord,
  isSafePublicHttpUrl,
  publicCatalogueRecord,
  readCatalogueRecord,
} from '@/lib/catalogue/records';
import {
  CatalogueServiceError,
  loadAdminOpportunityCatalogue,
  loadPublishedOpportunityCatalogue,
  moderateOpportunityServer,
  submitOpportunityForReviewServer,
  upsertAdminOpportunityServer,
} from '@/lib/catalogue/server';

const ROOT = resolve(import.meta.dir, '../../..');

function makeActor(overrides: Partial<VerifiedServerIdentity> = {}): VerifiedServerIdentity {
  return {
    uid: 'uid-admin-1',
    email: 'admin@eligibleiq.in',
    emailVerified: true,
    displayName: 'Platform Admin',
    provider: 'firebase',
    authMethod: 'google',
    adminRole: 'admin',
    adminPermissions: [
      'view_opportunities_cms',
      'create_opportunity',
      'edit_opportunity',
      'publish_opportunity',
      'approve_reject_opportunity',
      'archive_expire_opportunity',
    ],
    issuedAtSec: 1700000000,
    expiresAtSec: 1999999999,
    tokenHash: 'tok-hash',
    roleStorageAvailable: true,
    ...overrides,
  };
}

function makeBaseOppPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'ISRO Summer Research Fellowship 2027',
    organization: 'ISRO',
    category: 'Research',
    classification: 'Fellowship',
    summary: 'Verified research fellowship program open to undergraduate engineering students.',
    location: 'Bengaluru',
    workMode: 'On-site',
    compensation: 'INR 35,000 / month',
    compensationType: 'Stipend',
    deadline: '2027-04-30',
    deadlineType: 'Officially announced',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech', 'B.E.'],
    eligibleBatches: [2027, 2028],
    maxExperienceMonths: 12,
    requiredSkills: ['Python', 'C++'],
    requiredExam: 'None',
    officialUrl: 'https://www.isro.gov.in/careers',
    applicationUrl: 'https://www.isro.gov.in/careers/apply',
    sourceType: 'Official source',
    sourceName: 'ISRO Careers Portal',
    lastChecked: '2026-12-09T09:00:00.000Z',
    status: 'published',
    lifecycleState: 'published',
    verificationStatus: 'officially_verified',
    lastVerifiedAt: '2026-12-09T09:00:00.000Z',
    verifiedBy: 'uid-admin-1',
    verificationMethod: 'official_portal_check',
    verificationNotes: 'Verified directly on isro.gov.in circular #2027-04.',
    primarySourceId: 'src-isro-official',
    createdBy: 'uid-admin-1',
    ...overrides,
  };
}

interface MockDbOptions {
  failOnAuditCreate?: boolean;
  failOnSetPathPrefix?: string;
}

function createTransactionalMockDb(
  initialEntries: Array<[string, Record<string, unknown>]> = [],
  options: MockDbOptions = {}
) {
  const store = new Map<string, Record<string, unknown>>(
    initialEntries.map(([k, v]) => [k, structuredClone(v)])
  );

  const makeSnap = (colName: string, filterFn?: (d: Record<string, unknown>) => boolean, max?: number) => {
    let entries = Array.from(store.entries()).filter(([k, v]) => {
      if (!k.startsWith(`${colName}/`)) return false;
      const rest = k.slice(colName.length + 1);
      if (rest.includes('/')) return false;
      return filterFn ? filterFn(v) : true;
    });
    if (typeof max === 'number') {
      entries = entries.slice(0, max);
    }
    return {
      size: entries.length,
      docs: entries.map(([k, v]) => ({
        id: k.slice(colName.length + 1),
        ref: { path: k },
        data: () => structuredClone(v),
      })),
    };
  };

  const makeQuery = (colName: string, filterFn?: (d: Record<string, unknown>) => boolean, max?: number) => ({
    where: (field: string, _op: string, value: unknown) =>
      makeQuery(
        colName,
        (d) => (filterFn ? filterFn(d) : true) && d[field] === value,
        max
      ),
    limit: (n: number) => makeQuery(colName, filterFn, n),
    get: async () => makeSnap(colName, filterFn, max),
  });

  const db = {
    collection: (colName: string) => ({
      doc: (id: string) => ({
        path: `${colName}/${id}`,
        id,
      }),
      where: (field: string, _op: string, value: unknown) =>
        makeQuery(colName, (d) => d[field] === value),
      limit: (n: number) => makeQuery(colName, undefined, n),
      get: async () => makeSnap(colName),
    }),
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      // Stage writes and apply atomically ONLY if transaction callback succeeds
      const stagedOps: Array<
        | { type: 'set'; path: string; data: Record<string, unknown>; merge: boolean }
        | { type: 'create'; path: string; data: Record<string, unknown> }
        | { type: 'delete'; path: string }
      > = [];

      const tx = {
        get: async (ref: { path: string }) => {
          const val = store.get(ref.path);
          return {
            exists: val !== undefined,
            data: () => (val ? structuredClone(val) : undefined),
          };
        },
        set: (ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
          if (options.failOnSetPathPrefix && ref.path.startsWith(options.failOnSetPathPrefix)) {
            throw new Error(`Simulated write failure on ${ref.path}`);
          }
          stagedOps.push({
            type: 'set',
            path: ref.path,
            data: structuredClone(data),
            merge: Boolean(opts?.merge),
          });
        },
        create: (ref: { path: string }, data: Record<string, unknown>) => {
          if (options.failOnAuditCreate && ref.path.startsWith('adminAuditLogs/')) {
            throw new Error('Simulated audit log write failure');
          }
          if (store.has(ref.path)) {
            throw new Error(`Document already exists: ${ref.path}`);
          }
          stagedOps.push({
            type: 'create',
            path: ref.path,
            data: structuredClone(data),
          });
        },
        delete: (ref: { path: string }) => {
          stagedOps.push({ type: 'delete', path: ref.path });
        },
      };

      const result = await fn(tx);
      for (const op of stagedOps) {
        if (op.type === 'delete') {
          store.delete(op.path);
        } else if (op.type === 'set' && op.merge) {
          const prev = store.get(op.path) ?? {};
          store.set(op.path, { ...prev, ...op.data });
        } else {
          store.set(op.path, op.data);
        }
      }
      return result;
    },
  } as unknown as Firestore;

  return { db, store };
}

describe('Prompt 01B.06A — Authoritative Live Opportunity Catalogue & Secure Publication Boundary', () => {
  it('1. Separates public discovery from administrative visibility and enforces admin RBAC', async () => {
    const { db } = createTransactionalMockDb([
      ['opportunities/opp-live', makeBaseOppPayload()],
      ['opportunities/opp-pending', makeBaseOppPayload({ status: 'pending_review', lifecycleState: 'needs_review', verificationStatus: 'community_unverified' })],
      ['opportunities/opp-draft', makeBaseOppPayload({ status: 'draft', lifecycleState: 'discovered' })],
      ['opportunities/opp-expired', makeBaseOppPayload({ status: 'expired', lifecycleState: 'expired' })],
      ['opportunities/opp-rejected', makeBaseOppPayload({ status: 'published', verificationStatus: 'rejected', lifecycleState: 'rejected' })],
      ['opportunities/opp-quarantined', makeBaseOppPayload({ status: 'published', quarantinedForReview: true, quarantineReason: 'needs_source_check' })],
      ['opportunities/opp-demo', makeBaseOppPayload({ status: 'published', isDemoData: true })],
    ]);

    const publicRecords = await loadPublishedOpportunityCatalogue({ db });
    expect(publicRecords.map((r) => r.id)).toEqual(['opp-live']);

    const adminViewer = makeActor({
      uid: 'uid-viewer',
      adminRole: 'viewer',
      adminPermissions: ['view_opportunities_cms'],
    });
    const adminView = await loadAdminOpportunityCatalogue(adminViewer, { db });
    expect(adminView.opportunities.length).toBe(7);
    expect(adminView.legacyReconciliationPlan.dryRunOnly).toBe(true);

    const student = makeActor({ uid: 'uid-student', adminRole: 'none', adminPermissions: [] });
    await expect(loadAdminOpportunityCatalogue(student, { db })).rejects.toMatchObject({
      code: 'FORBIDDEN',
      statusCode: 403,
    });

    const unverifiedAdmin = makeActor({ emailVerified: false });
    await expect(loadAdminOpportunityCatalogue(unverifiedAdmin, { db })).rejects.toMatchObject({
      code: 'FORBIDDEN',
      statusCode: 403,
    });

    const storageUnavailableAdmin = makeActor({ roleStorageAvailable: false });
    await expect(
      loadAdminOpportunityCatalogue(storageUnavailableAdmin, { db })
    ).rejects.toMatchObject({
      code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
      statusCode: 503,
    });
  });

  it('2. Excludes unverified, draft, expired, rejected, quarantined, and demo records from public discovery and blocks demo persistence', async () => {
    const base = readCatalogueRecord('opp-valid', makeBaseOppPayload())!;
    expect(isLivePublicRecord(base)).toBe(true);
    expect(hasRecordedVerificationEvidence(base)).toBe(true);

    expect(isLivePublicRecord({ ...base, status: 'pending_review' })).toBe(false);
    expect(isLivePublicRecord({ ...base, status: 'expired' })).toBe(false);
    expect(isLivePublicRecord({ ...base, lifecycleState: 'archived' })).toBe(false);
    expect(isLivePublicRecord({ ...base, lifecycleState: 'closed' })).toBe(false);
    expect(isLivePublicRecord({ ...base, lifecycleState: 'rejected' })).toBe(false);
    expect(isLivePublicRecord({ ...base, verificationStatus: 'rejected' })).toBe(false);
    expect(isLivePublicRecord({ ...base, verificationStatus: 'needs_review' })).toBe(false);
    expect(isLivePublicRecord({ ...base, verificationStatus: 'community_unverified' })).toBe(false);
    expect(isLivePublicRecord({ ...base, quarantinedForReview: true })).toBe(false);
    expect(isLivePublicRecord({ ...base, isDemoData: true })).toBe(false);

    // Unverified community submission excluded
    expect(
      isLivePublicRecord({
        ...base,
        sourceType: 'Community submission',
        verificationStatus: undefined,
        lastVerifiedAt: undefined,
      })
    ).toBe(false);

    // Fixture ID without recorded verification evidence excluded
    const fixtureId = INITIAL_OPPORTUNITIES[0].id;
    expect(
      isLivePublicRecord({
        ...base,
        id: fixtureId,
        verificationStatus: undefined,
        lastVerifiedAt: undefined,
      })
    ).toBe(false);

    const { db } = createTransactionalMockDb([
      ['opportunities/opp-demo-stored', makeBaseOppPayload({ status: 'pending_review', isDemoData: true })],
    ]);
    const student = makeActor({ uid: 'uid-student', adminRole: 'none', adminPermissions: [] });
    const admin = makeActor({ uid: 'uid-admin-2' });

    await expect(
      submitOpportunityForReviewServer(student, makeBaseOppPayload({ isDemoData: true }), { db })
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

    await expect(
      upsertAdminOpportunityServer(
        admin,
        { ...makeBaseOppPayload({ isDemoData: true }), targetStatus: 'published' },
        { db }
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

    await expect(
      moderateOpportunityServer(
        admin,
        {
          opportunityId: 'opp-demo-stored',
          targetStatus: 'published',
          verificationStatus: 'officially_verified',
          verificationMethod: 'manual',
        },
        { db }
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
  });

  it('3. Rejects unsafe URLs across schemes, credentials, loopback, link-local metadata, and private networks', async () => {
    const unsafeUrls = [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'https://user:pass@isro.gov.in/careers',
      'https://isro.gov.in/careers\nLocation: evil',
      'http://localhost:3000/admin',
      'http://127.0.0.1/internal',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.5/secret',
      'http://192.168.1.10/panel',
      'http://172.16.0.4/internal',
      'https://service.internal/jobs',
      'https://host.local/jobs',
      'http://[::1]:8080/jobs',
    ];

    for (const badUrl of unsafeUrls) {
      expect(isSafePublicHttpUrl(badUrl)).toBe(false);
      expect(readCatalogueRecord('opp-bad', makeBaseOppPayload({ officialUrl: badUrl }))).toBeNull();
      expect(readCatalogueRecord('opp-bad-app', makeBaseOppPayload({ applicationUrl: badUrl }))).toBeNull();
      expect(readCatalogueRecord('opp-bad-canon', makeBaseOppPayload({ canonicalUrl: badUrl }))).toBeNull();
    }

    expect(isSafePublicHttpUrl('https://www.isro.gov.in/careers')).toBe(true);
    expect(isSafePublicHttpUrl('https://careers.google.com/jobs/results/?q=intern')).toBe(true);

    const { db } = createTransactionalMockDb();
    const admin = makeActor();
    await expect(
      upsertAdminOpportunityServer(
        admin,
        {
          ...makeBaseOppPayload({ officialUrl: 'http://169.254.169.254/latest/meta-data/' }),
          targetStatus: 'published',
        },
        { db }
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
  });

  it('4. Strips all sensitive administrative and submitter metadata from public catalogue projections', async () => {
    const { db, store } = createTransactionalMockDb();
    const admin = makeActor({ uid: 'uid-publisher-1' });

    const published = await upsertAdminOpportunityServer(
      admin,
      {
        ...makeBaseOppPayload({
          id: 'opp-sensitive-check',
          createdBy: 'uid-secret-submitter',
          privateReviewerNotes: 'Internal escalation: verify signatory email',
          submittedByMemberUid: 'uid-org-member-9',
          submittedByMemberEmail: 'private.member@org.edu',
          organizationId: 'org-internal-42',
          alternateSources: ['internal-sheet-1'],
        }),
        id: 'opp-sensitive-check',
        targetStatus: 'published',
        verificationStatus: 'officially_verified',
        verificationMethod: 'official_portal_check',
        verificationNotes: 'Reviewed private PDF letter from registrar.',
        primarySourceId: 'src-internal-99',
      },
      { db, nowIso: '2026-12-09T12:00:00.000Z' }
    );

    expect(published.publicProjectionSynced).toBe(true);

    const publicDoc = store.get('publicOpportunities/opp-sensitive-check') as Record<string, unknown>;
    expect(publicDoc).toBeDefined();

    const publicFromApi = (await loadPublishedOpportunityCatalogue({ db }))[0] as unknown as Record<string, unknown>;
    const projectedDirect = publicCatalogueRecord(published.opportunity) as unknown as Record<string, unknown>;

    for (const view of [publicDoc, publicFromApi, projectedDirect]) {
      expect(view.createdBy).toBe('');
      expect(view.verifiedBy).toBeUndefined();
      expect(view.verificationNotes).toBeUndefined();
      expect(view.verificationMethod).toBeUndefined();
      expect(view.primarySourceId).toBeUndefined();
      expect(view.alternateSources).toBeUndefined();
      expect(view.privateReviewerNotes).toBeUndefined();
      expect(view.submittedByMemberUid).toBeUndefined();
      expect(view.submittedByMemberEmail).toBeUndefined();
      expect(view.organizationId).toBeUndefined();
      expect(view.quarantinedForReview).toBeUndefined();
      expect(view.quarantineReason).toBeUndefined();
      expect(view.isDemoData).toBeUndefined();
    }
  });

  it('5. Blocks unauthorized publication, moderator publish bypass, self-approval, and missing verification evidence', async () => {
    const { db, store } = createTransactionalMockDb();
    const student = makeActor({ uid: 'uid-student-1', adminRole: 'none', adminPermissions: [] });
    const viewer = makeActor({
      uid: 'uid-viewer-1',
      adminRole: 'viewer',
      adminPermissions: ['view_opportunities_cms'],
    });
    const moderator = makeActor({
      uid: 'uid-mod-1',
      adminRole: 'moderator',
      adminPermissions: ['view_opportunities_cms', 'approve_reject_opportunity', 'edit_opportunity'],
    });
    const admin1 = makeActor({ uid: 'uid-admin-1' });
    const admin2 = makeActor({ uid: 'uid-admin-2', email: 'admin2@eligibleiq.in' });

    // Student submission ALWAYS lands in pending_review / community_unverified even if caller tries to force published
    const submission = await submitOpportunityForReviewServer(
      student,
      makeBaseOppPayload({
        status: 'published',
        verificationStatus: 'officially_verified',
        lifecycleState: 'published',
      }),
      { db, nowIso: '2026-12-09T10:00:00.000Z' }
    );
    expect(submission.opportunity.status).toBe('pending_review');
    expect(submission.opportunity.verificationStatus).toBe('community_unverified');
    expect(store.has(`publicOpportunities/${submission.opportunity.id}`)).toBe(false);

    // Student, viewer, and moderator cannot publish
    for (const actor of [student, viewer, moderator]) {
      await expect(
        upsertAdminOpportunityServer(
          actor,
          {
            ...makeBaseOppPayload(),
            targetStatus: 'published',
            verificationStatus: 'officially_verified',
            verificationMethod: 'official_portal_check',
          },
          { db }
        )
      ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

      await expect(
        moderateOpportunityServer(
          actor,
          {
            opportunityId: submission.opportunity.id,
            targetStatus: 'published',
            verificationStatus: 'officially_verified',
            verificationMethod: 'official_portal_check',
          },
          { db }
        )
      ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    }

    // Admin cannot publish without explicit verificationStatus or verification evidence
    await expect(
      moderateOpportunityServer(
        admin1,
        {
          opportunityId: submission.opportunity.id,
          targetStatus: 'published',
        },
        { db }
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

    await expect(
      moderateOpportunityServer(
        admin1,
        {
          opportunityId: submission.opportunity.id,
          targetStatus: 'published',
          verificationStatus: 'officially_verified',
        },
        { db }
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

    // Admin submits pending_review record -> cannot self-approve it
    const adminSubmission = await submitOpportunityForReviewServer(
      admin1,
      makeBaseOppPayload(),
      { db, nowIso: '2026-12-09T10:05:00.000Z' }
    );
    await expect(
      moderateOpportunityServer(
        admin1,
        {
          opportunityId: adminSubmission.opportunity.id,
          targetStatus: 'published',
          verificationStatus: 'officially_verified',
          verificationMethod: 'official_portal_check',
        },
        { db }
      )
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    // Second authorized admin CAN publish with recorded verification evidence
    const approved = await moderateOpportunityServer(
      admin2,
      {
        opportunityId: adminSubmission.opportunity.id,
        targetStatus: 'published',
        verificationStatus: 'officially_verified',
        verificationMethod: 'official_portal_check',
        verificationNotes: 'Independent second-reviewer confirmation.',
      },
      { db, nowIso: '2026-12-09T10:10:00.000Z' }
    );
    expect(approved.opportunity.status).toBe('published');
    expect(approved.publicProjectionSynced).toBe(true);
    expect(store.has(`publicOpportunities/${adminSubmission.opportunity.id}`)).toBe(true);
  });

  it('6. Prevents partial persistence on transactional failure and removes fabricated/optimistic client publication paths', async () => {
    const { db, store } = createTransactionalMockDb([], { failOnAuditCreate: true });
    const admin = makeActor();

    await expect(
      upsertAdminOpportunityServer(
        admin,
        {
          ...makeBaseOppPayload(),
          id: 'opp-atomic-rollback',
          targetStatus: 'published',
          verificationStatus: 'officially_verified',
          verificationMethod: 'official_portal_check',
        },
        { db }
      )
    ).rejects.toThrow('Simulated audit log write failure');

    expect(store.has('opportunities/opp-atomic-rollback')).toBe(false);
    expect(store.has('publicOpportunities/opp-atomic-rollback')).toBe(false);

    const providerSource = readFileSync(resolve(ROOT, 'components/FirebaseProvider.tsx'), 'utf8');
    const adminWorkspaceSource = readFileSync(
      resolve(ROOT, 'components/AdminDashboardWorkspace.tsx'),
      'utf8'
    );
    const orgPortalSource = readFileSync(
      resolve(ROOT, 'components/OrganizationPortalWorkspace.tsx'),
      'utf8'
    );

    // No fabricated verification dates or synthetic URL fallbacks
    expect(providerSource).not.toContain('2026-11-01');
    expect(providerSource).not.toContain('https://india.gov.in');
    expect(adminWorkspaceSource).not.toContain('INITIAL_OPPORTUNITIES');
    expect(orgPortalSource).not.toContain('INITIAL_OPPORTUNITIES');
    // Admin persistence must fail truthfully rather than claiming success optimistically
    expect(adminWorkspaceSource).toContain('if (!persisted.ok)');
  });

  it('7. Clears admin-only opportunity records and aborts stale loads on account switching or admin downgrade', () => {
    const providerSource = readFileSync(resolve(ROOT, 'components/FirebaseProvider.tsx'), 'utf8');
    expect(providerSource).toContain('authEpochRef');
    expect(providerSource).toContain('new AbortController()');
    expect(providerSource).toContain('prev.filter(isLivePublicRecord).map(publicCatalogueRecord)');
    expect(providerSource).toContain('res.status !== 401 && res.status !== 403');
  });

  it('8. Evaluates legacy published records non-destructively without fabricating verification evidence and supports quarantine', async () => {
    const verifiedOpp = readCatalogueRecord('opp-verified', makeBaseOppPayload())!;
    const legacyMissingVerification = readCatalogueRecord(
      'opp-legacy-1',
      makeBaseOppPayload({
        verificationStatus: undefined,
        lastVerifiedAt: undefined,
        verifiedBy: undefined,
        verificationNotes: undefined,
        verificationMethod: undefined,
      })
    )!;
    const legacyFixture = readCatalogueRecord(
      INITIAL_OPPORTUNITIES[0].id,
      makeBaseOppPayload({
        verificationStatus: undefined,
        lastVerifiedAt: undefined,
        verifiedBy: undefined,
      })
    )!;

    const legacyAssessment = classifyCatalogueRecordForLegacyReconciliation(
      legacyMissingVerification
    );
    expect(legacyAssessment.classification).toBe('legacy_published_missing_verification');
    expect(legacyAssessment.hasVerificationEvidence).toBe(false);
    expect(legacyAssessment.verificationMetadataMissing).toBe(true);
    expect(legacyAssessment.shouldQuarantineNonDestructively).toBe(true);
    expect(legacyAssessment.suggestedNonDestructivePatch).toMatchObject({
      quarantinedForReview: true,
      status: 'pending_review',
      verificationStatus: 'needs_review',
    });
    // Never fabricates verification dates or verified labels
    expect(legacyAssessment.suggestedNonDestructivePatch?.lastVerifiedAt).toBeUndefined();
    expect(legacyAssessment.suggestedNonDestructivePatch?.verifiedBy).toBeUndefined();

    const fixtureAssessment = classifyCatalogueRecordForLegacyReconciliation(legacyFixture);
    expect(fixtureAssessment.classification).toBe('fixture_without_evidence');
    expect(fixtureAssessment.publiclyDiscoverable).toBe(false);

    const plan = buildLegacyReconciliationPlan([
      verifiedOpp,
      legacyMissingVerification,
      legacyFixture,
    ]);
    expect(plan.dryRunOnly).toBe(true);
    expect(plan.destructiveDeletesPermitted).toBe(false);
    expect(plan.fabricatesVerificationEvidence).toBe(false);
    expect(plan.counts.verified_live).toBe(1);
    expect(plan.counts.legacy_published_missing_verification).toBe(1);
    expect(plan.counts.fixture_without_evidence).toBe(1);
    expect(plan.quarantineCandidateIds).toEqual(['opp-legacy-1', INITIAL_OPPORTUNITIES[0].id]);

    // Non-destructive quarantine removes public projection while preserving raw /opportunities record
    const { db, store } = createTransactionalMockDb([
      ['opportunities/opp-legacy-1', legacyMissingVerification as unknown as Record<string, unknown>],
      ['publicOpportunities/opp-legacy-1', publicCatalogueRecord(legacyMissingVerification) as unknown as Record<string, unknown>],
    ]);
    const moderator = makeActor({
      uid: 'uid-mod-1',
      adminRole: 'moderator',
      adminPermissions: ['view_opportunities_cms', 'approve_reject_opportunity'],
    });
    const quarantined = await moderateOpportunityServer(
      moderator,
      {
        opportunityId: 'opp-legacy-1',
        targetStatus: 'quarantined',
        reason: 'Legacy record lacks verification timestamp and official circular link.',
      },
      { db, nowIso: '2026-12-09T11:00:00.000Z' }
    );
    expect(quarantined.opportunity.quarantinedForReview).toBe(true);
    expect(quarantined.opportunity.status).toBe('pending_review');
    expect(quarantined.publicProjectionSynced).toBe(false);
    expect(store.has('opportunities/opp-legacy-1')).toBe(true);
    expect(store.has('publicOpportunities/opp-legacy-1')).toBe(false);
    expect(store.has(`adminAuditLogs/${quarantined.auditEventId}`)).toBe(true);
  });

  it('9. Fails truthfully with 503 when catalogue storage is unavailable and never substitutes synthetic fixtures', async () => {
    await expect(
      loadPublishedOpportunityCatalogue({ db: null })
    ).rejects.toBeInstanceOf(CatalogueServiceError);

    await expect(
      loadPublishedOpportunityCatalogue({ db: null })
    ).rejects.toMatchObject({
      code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
      statusCode: 503,
    });

    const admin = makeActor();
    await expect(
      loadAdminOpportunityCatalogue(admin, { db: null })
    ).rejects.toMatchObject({
      code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
      statusCode: 503,
    });

    // Public discovery service defaults to an empty catalogue, never INITIAL_OPPORTUNITIES
    const defaultQuery = queryPublicOpportunities({ page: 1, pageSize: 20 });
    expect(defaultQuery.opportunities).toEqual([]);
    expect(defaultQuery.pagination.totalItems).toBe(0);
  });

  it('10. Validates optional assessmentDate and applicationFee on write/read/public projection and never infers exam dates or free fees', async () => {
    const { db, store } = createTransactionalMockDb();
    const admin = makeActor();

    const withMetadata = await upsertAdminOpportunityServer(
      admin,
      {
        ...makeBaseOppPayload({
          requiredExam: 'GATE',
          assessmentDate: '2027-02-14',
          applicationFee: 'INR 1,800 (General) / INR 900 (SC/ST/PwD)',
        }),
        id: 'opp-gate-with-meta',
        targetStatus: 'published',
        verificationStatus: 'officially_verified',
        verificationMethod: 'official_portal_check',
      },
      { db, nowIso: '2026-12-10T10:00:00.000Z' }
    );
    expect(withMetadata.opportunity.assessmentDate).toBe('2027-02-14');
    expect(withMetadata.opportunity.applicationFee).toBe(
      'INR 1,800 (General) / INR 900 (SC/ST/PwD)'
    );

    const publicWithMeta = store.get('publicOpportunities/opp-gate-with-meta')!;
    expect(publicWithMeta.assessmentDate).toBe('2027-02-14');
    expect(publicWithMeta.applicationFee).toBe('INR 1,800 (General) / INR 900 (SC/ST/PwD)');

    // When omitted even with requiredExam='GATE', neither assessmentDate nor applicationFee='Free' is inferred
    const withoutMetadata = await upsertAdminOpportunityServer(
      admin,
      {
        ...makeBaseOppPayload({ requiredExam: 'GATE' }),
        id: 'opp-gate-without-meta',
        targetStatus: 'published',
        verificationStatus: 'officially_verified',
        verificationMethod: 'official_portal_check',
      },
      { db, nowIso: '2026-12-10T10:05:00.000Z' }
    );
    expect(withoutMetadata.opportunity.assessmentDate).toBeUndefined();
    expect(withoutMetadata.opportunity.applicationFee).toBeUndefined();

    const publicWithoutMeta = store.get('publicOpportunities/opp-gate-without-meta')!;
    expect(publicWithoutMeta.assessmentDate).toBeUndefined();
    expect(publicWithoutMeta.applicationFee).toBeUndefined();

    // Reject impossible calendar dates (2027-02-29, 2026-02-31) and tentative text
    for (const badDate of ['2027-02-29', '2026-02-31', 'Tentative Feb 2027']) {
      await expect(
        upsertAdminOpportunityServer(
          admin,
          {
            ...makeBaseOppPayload({ assessmentDate: badDate }),
            id: 'opp-bad-assessment-date',
          },
          { db }
        )
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    }

    // Reject script payloads in applicationFee
    await expect(
      upsertAdminOpportunityServer(
        admin,
        {
          ...makeBaseOppPayload({ applicationFee: '<script>alert(1)</script> INR 500' }),
          id: 'opp-bad-fee-xss',
        },
        { db }
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

    // Stored record with corrupt metadata is rejected by strict readCatalogueRecord
    expect(
      readCatalogueRecord('opp-corrupt-meta', makeBaseOppPayload({ assessmentDate: '2027-02-29' }))
    ).toBeNull();
    expect(
      readCatalogueRecord(
        'opp-corrupt-fee',
        makeBaseOppPayload({ applicationFee: 'javascript:alert(1)' })
      )
    ).toBeNull();
  });
});
