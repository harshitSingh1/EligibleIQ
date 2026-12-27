import { expect, test } from 'bun:test';
import {
  executeAdminOrganizationVerificationDecision,
  type OrganizationAccount,
} from '../../organizations/organization-engine';

const organization: OrganizationAccount = {
  id: 'example', slug: 'example', displayName: 'Example', legalName: 'Example',
  organizationType: 'Company', officialWebsite: 'https://example.org',
  description: '', country: 'India', stateRegion: '', city: '',
  officialContactEmail: 'contact@example.net', publicContactInfo: '', industryDomain: '',
  representativeName: 'Applicant', representativeDesignation: 'Recruiter',
  representativeWorkEmail: 'applicant@example.net', registrationIdentifier: '',
  authorityProofSummary: '', supportingReferences: '', verificationNotesFromOrg: '',
  verificationStatus: 'Pending Verification', organizationStatus: 'Pending Verification',
  createdByUid: 'owner', createdAt: '2026-12-01', updatedAt: '2026-12-01',
};
const adminActor = {
  uid: 'reviewer', email: 'reviewer@example.org', emailVerified: true,
  role: 'admin' as const, displayName: 'Reviewer',
};

for (const decision of ['under_review','approve_verified','request_more_info','reject','suspend'] as const) {
  test('new organization without private notes has a Firestore-safe decision: ' + decision, () => {
    const result = executeAdminOrganizationVerificationDecision({
      organization, adminActor, decision, internalReviewerNotes: '',
      decisionReason: ['under_review','approve_verified'].includes(decision) ? '' : 'Review reason',
    });
    expect(result.success).toBe(true);
    for (const value of [result.updatedOrganization, result.auditEvent]) {
      expect(value).toBeDefined();
      expect(Object.values(value!)).not.toContain(undefined);
    }
    expect(result.updatedOrganization?.verifiedByUid).toBe(decision==='approve_verified' ? 'reviewer' : undefined);
  });
}

test('empty reviewer input preserves existing notes and a rejection still requires a reason', () => {
  const input = { organization: {...organization, internalReviewerNotes:'Existing note'},
    adminActor, decisionReason:'', internalReviewerNotes:' ' };
  expect(executeAdminOrganizationVerificationDecision({...input,decision:'under_review'})
    .updatedOrganization?.internalReviewerNotes).toBe('Existing note');
  expect(executeAdminOrganizationVerificationDecision({...input,decision:'reject'}).success).toBe(false);
});
