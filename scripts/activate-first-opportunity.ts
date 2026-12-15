/**
 * Owner-operated activation script for the first verified production opportunity
 * (JNCASR Summer Research Fellowship Programme 2027).
 *
 * Security invariants:
 * - Dry-run by default; requires explicit `--apply` to mutate Firestore.
 * - Requires `--email=<verifiedOwnerOrAdminEmail>` and verifies Firebase Auth +
 *   authoritative Firestore `adminRoles` before calling `upsertAdminOpportunityServer`
 *   (or `submitOpportunityForReviewServer` when `--submit-review` is specified).
 * - Never bypasses RBAC, never fabricates verification evidence, never hardcodes secrets.
 *
 * Usage:
 *   bun scripts/activate-first-opportunity.ts --email=sharshitsingh007@gmail.com
 *   bun scripts/activate-first-opportunity.ts --email=sharshitsingh007@gmail.com --apply --publish
 *   bun scripts/activate-first-opportunity.ts --email=sharshitsingh007@gmail.com --apply --submit-review
 */
import { createHash } from 'node:crypto';
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { createFirestoreAdminRoleRepository } from '@/lib/backend/auth/admin-role-registry';
import { ROLE_PERMISSIONS_MAP, type AdminRole } from '@/lib/admin/admin-engine';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import {
  submitOpportunityForReviewServer,
  upsertAdminOpportunityServer,
  type AdminUpsertOpportunityInput,
} from '@/lib/catalogue/server';

export const VERIFIED_FIRST_OPPORTUNITY_ID = 'opp-jncasr-srfp-2027';

export const VERIFIED_FIRST_OPPORTUNITY_INPUT: AdminUpsertOpportunityInput = {
  id: VERIFIED_FIRST_OPPORTUNITY_ID,
  title: 'JNCASR Summer Research Fellowship Programme (SRFP) 2027',
  organization: 'Jawaharlal Nehru Centre for Advanced Scientific Research (JNCASR)',
  category: 'Research',
  classification: 'Summer Research Fellowship',
  summary:
    'Two months (April–July 2027) of funded research training for undergraduate and postgraduate Science and Engineering students under scientists at JNCASR Bengaluru and partner institutes across India in Life Sciences, Chemical Sciences, Chemical Biology, Physical Sciences, Materials Science, and Engineering Sciences.',
  location: 'Bengaluru & Partner Institutes (Pan-India)',
  workMode: 'On-site',
  compensation: 'Rs. 12,500/month + 3AC train travel support',
  compensationType: 'Stipend',
  openingDate: '2026-12-02',
  deadline: '2027-01-15',
  deadlineType: 'Officially announced',
  eligibleStages: ['First Year', 'Second Year', 'Third Year', 'Final Year'],
  eligibleDegrees: [
    'B.Sc.',
    'B.S.',
    'B.E.',
    'B.Tech',
    'Int. M.Sc./BS-MS',
    'M.Sc.',
    'M.E.',
    'M.Tech',
    'MBBS',
    'BVSc',
  ],
  eligibleBranches: [
    'Life Sciences',
    'Chemical Sciences',
    'Chemical Biology',
    'Physical Sciences',
    'Materials Science',
    'Engineering Sciences',
  ],
  eligibleBatches: [2027, 2028, 2029, 2030],
  maxExperienceMonths: 0,
  minPercentage: 60,
  ambiguousEligibilityNote:
    'Minimum 65% aggregate and core subjects (excluding languages) in Class X and Class XII, and minimum 60% in completed semesters of qualifying degree. Mathematics in Class X and XII required for Chemical Sciences and Chemical Biology tracks; year-of-study criteria depend on degree.',
  requiredSkills: ['Scientific Research', 'Laboratory Training', 'Academic Merit'],
  requiredExam: 'None',
  officialUrl: 'https://www.jncasr.ac.in/announcements/applications-srfp-2027-opened',
  applicationUrl: 'https://srfp.aitchnu.tech/landing',
  canonicalUrl: 'https://www.jncasr.ac.in/academic/fandeprogrammes/srfp',
  sourceType: 'Official source',
  sourceName: 'Jawaharlal Nehru Centre for Advanced Scientific Research (JNCASR)',
  selectionProcess:
    'Merit-based selection based on Class X, Class XII, and completed degree academic records plus referee evaluation.',
  importantDates:
    'Applications opened: 2026-12-02; Last date to apply: 2027-01-15; Research fellowship tenure: 2 continuous months during April–July 2027.',
  applicationInstructions:
    'Register and submit the online application on the official JNCASR SRFP 2027 portal linked from jncasr.ac.in/announcements/applications-srfp-2027-opened and provide accurate referee details so the automated recommendation link is dispatched.',
  requiredDocuments: [
    'Class X & Class XII marksheets',
    'Completed degree semester transcripts',
    'Referee contact details for online recommendation',
  ],
  verificationStatus: 'officially_verified',
  verificationMethod: 'Official JNCASR announcement notice & SRFP 2027 portal inspection',
  supportingEvidence:
    'Verified live on 2026-12-14 against official notice https://www.jncasr.ac.in/announcements/applications-srfp-2027-opened (submitted 02/12/2026), programme page https://www.jncasr.ac.in/academic/fandeprogrammes/srfp, and application portal https://srfp.aitchnu.tech/landing (Deadline: 15 Jan 2027, Fellowship: Rs. 12,500/month + 3AC train fare).',
  verificationNotes:
    'Verified official JNCASR SRFP 2027 announcement and live application portal before initial catalogue activation.',
  reason: 'Initial production catalogue activation with official verified opportunity.',
};

async function main() {
  const args = process.argv.slice(2);
  const email = args
    .find((a) => a.startsWith('--email='))
    ?.slice(8)
    .trim()
    .toLowerCase();
  const apply = args.includes('--apply');
  const publish = args.includes('--publish');
  const submitReview = args.includes('--submit-review');

  if (!email) {
    throw new Error('Provide --email=<verified-admin-email>.');
  }

  const auth = getFirebaseAdminAuth();
  const db = getFirebaseAdminFirestore();
  if (!auth || !db) {
    throw new Error(
      'Firebase Admin SDK credentials (FIREBASE_SERVICE_ACCOUNT_KEY) are required to run this script.'
    );
  }

  const user = await auth.getUserByEmail(email);
  if (user.disabled || !user.emailVerified || user.email?.toLowerCase() !== email) {
    throw new Error('Firebase user is disabled, unverified, or email mismatch.');
  }

  const roleRepo = createFirestoreAdminRoleRepository(db);
  const roleRecord = await roleRepo.getRoleByUid(user.uid);
  const adminRole: AdminRole =
    roleRecord && roleRecord.status === 'active' ? roleRecord.role : 'none';

  const nowSec = Math.floor(Date.now() / 1000);
  const actor: VerifiedServerIdentity = {
    uid: user.uid,
    email,
    emailVerified: true,
    displayName: user.displayName || email,
    provider: 'firebase',
    authMethod: 'google',
    adminRole,
    adminPermissions: ROLE_PERMISSIONS_MAP[adminRole] ?? [],
    issuedAtSec: nowSec,
    expiresAtSec: nowSec + 3600,
    tokenHash: createHash('sha256').update(`${user.uid}:${nowSec}`).digest('hex'),
    roleStorageAvailable: true,
  };

  if (!apply) {
    console.log(
      JSON.stringify(
        {
          mode: 'dry_run',
          actorUid: actor.uid,
          actorEmail: actor.email,
          actorRole: actor.adminRole,
          requestedAction: submitReview
            ? 'submit_for_review'
            : publish
              ? 'publish'
              : 'pending_review',
          candidateId: VERIFIED_FIRST_OPPORTUNITY_ID,
          title: VERIFIED_FIRST_OPPORTUNITY_INPUT.title,
          officialUrl: VERIFIED_FIRST_OPPORTUNITY_INPUT.officialUrl,
          deadline: VERIFIED_FIRST_OPPORTUNITY_INPUT.deadline,
        },
        null,
        2
      )
    );
    return;
  }

  if (submitReview) {
    const submitted = await submitOpportunityForReviewServer(
      actor,
      VERIFIED_FIRST_OPPORTUNITY_INPUT,
      { db }
    );
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: 'submit_review',
          opportunityId: submitted.opportunity.id,
          status: submitted.opportunity.status,
          auditEventId: submitted.auditEventId,
        },
        null,
        2
      )
    );
    return;
  }

  const res = await upsertAdminOpportunityServer(
    actor,
    {
      ...VERIFIED_FIRST_OPPORTUNITY_INPUT,
      targetStatus: publish ? 'published' : 'pending_review',
    },
    { db }
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: publish ? 'published' : 'pending_review',
        opportunityId: res.opportunity.id,
        status: res.opportunity.status,
        publicProjectionSynced: res.publicProjectionSynced,
        auditEventId: res.auditEventId,
      },
      null,
      2
    )
  );
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(
      err instanceof Error
        ? err.message
        : 'Opportunity activation aborted due to missing credentials or authorization.'
    );
    process.exitCode = 1;
  });
}
