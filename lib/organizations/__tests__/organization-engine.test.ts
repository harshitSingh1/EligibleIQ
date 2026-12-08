import { describe, expect, it } from 'bun:test';
import {
  INITIAL_ORGANIZATION_ACCOUNTS,
  INITIAL_ORGANIZATION_MEMBERSHIPS,
  buildInitialOrganizationSubmissions,
  buildInitialOrganizationCampaigns,
  hasOrganizationPermission,
  assertOrganizationTenantAccess,
  filterRecordsByTenant,
  registerOrganizationAccount,
  validateVerificationDocumentUpload,
  inspectVerificationStorageCapability,
  executeAdminOrganizationVerificationDecision,
  submitOrRespondOrganizationVerification,
  saveOrSubmitOrganizationOpportunity,
  executeAdminReviewOnOrgSubmission,
  detectMaterialChangesOnPublishedOpportunity,
  updateOrganizationProfileByMember,
  buildPublicOrganizationProfileView,
  createOrganizationInvitation,
  acceptOrganizationInvitation,
  updateOrRevokeOrganizationMember,
  evaluateAccountDeletionOrganizationOwnership,
  createOrUpdateOrganizationCampaign,
  executeAdminCampaignModeration,
  buildPublicCampaignPageView,
  computeOrganizationAnalytics,
  computeOrganizationDashboardMetrics,
} from '../organization-engine';
import { INITIAL_OPPORTUNITIES } from '../../opportunities-data';
import { AdminActorIdentity } from '../../admin/admin-engine';

describe('Prompt 17 — Employer, Organization & College Portal Engine', () => {
  const isroOrg = INITIAL_ORGANIZATION_ACCOUNTS.find(
    (o) => o.id === 'org-isro-nrsc'
  )!;
  const iitmOrg = INITIAL_ORGANIZATION_ACCOUNTS.find(
    (o) => o.id === 'org-iit-madras-nptel'
  )!;
  const krutrimOrg = INITIAL_ORGANIZATION_ACCOUNTS.find(
    (o) => o.id === 'org-krutrim-ai-labs'
  )!;

  const isroOwnerUser = {
    uid: 'seed-owner-isro',
    email: 'sharshitsingh007@gmail.com',
    emailVerified: true,
    displayName: 'Dr. K. Venugopal Rao (ISRO NRSC)',
  };

  const krutrimOwnerUser = {
    uid: 'seed-owner-krutrim',
    email: 'university-recruiting@olakrutrim.com',
    emailVerified: true,
    displayName: 'Ananya Deshmukh',
  };

  const platformAdmin: AdminActorIdentity = {
    uid: 'uid_super_admin_harshit',
    email: 'sharshitsingh007@gmail.com',
    displayName: 'Harshit Singh',
    role: 'super_admin',
    emailVerified: true,
  };

  // =========================================================================
  // 15.1 Authentication & RBAC Tests
  // =========================================================================
  describe('15.1 Authentication, RBAC & Multi-Tenant Isolation', () => {
    it('blocks unauthenticated users from organization access', () => {
      const unauthCheck = assertOrganizationTenantAccess({
        user: null,
        targetOrganizationId: 'org-isro-nrsc',
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        requiredPermission: 'view_org_workspace',
      });
      expect(unauthCheck.allowed).toBe(false);
      expect(unauthCheck.error).toContain('401');
    });

    it('prevents normal student users without organization membership from accessing /organization', () => {
      const studentCheck = assertOrganizationTenantAccess({
        user: {
          uid: 'student_uid_999',
          email: 'student@campus.edu',
          emailVerified: true,
        },
        targetOrganizationId: 'org-isro-nrsc',
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        requiredPermission: 'view_org_workspace',
      });
      expect(studentCheck.allowed).toBe(false);
      expect(studentCheck.error).toContain('Tenant isolation violation');
    });

    it('enforces strict tenant isolation so Organization A members cannot read or modify Organization B data', () => {
      const crossTenantCheck = assertOrganizationTenantAccess({
        user: krutrimOwnerUser,
        targetOrganizationId: 'org-isro-nrsc',
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        requiredPermission: 'view_org_workspace',
      });
      expect(crossTenantCheck.allowed).toBe(false);
      expect(crossTenantCheck.error).toContain('Tenant isolation violation');

      const allSubmissions = buildInitialOrganizationSubmissions();
      const krutrimOnly = filterRecordsByTenant(
        allSubmissions,
        'org-krutrim-ai-labs'
      );
      expect(krutrimOnly.length).toBeGreaterThan(0);
      expect(
        krutrimOnly.every((s) => s.organizationId === 'org-krutrim-ai-labs')
      ).toBe(true);
    });

    it('enforces Viewer and Analyst read-only restrictions and ensures organization roles never grant MaukaLoop Admin access', () => {
      expect(hasOrganizationPermission('viewer', 'view_org_workspace')).toBe(
        true
      );
      expect(
        hasOrganizationPermission('viewer', 'create_edit_opportunity')
      ).toBe(false);
      expect(hasOrganizationPermission('viewer', 'manage_member_roles')).toBe(
        false
      );
      expect(hasOrganizationPermission('analyst', 'view_org_analytics')).toBe(
        true
      );
      expect(
        hasOrganizationPermission('analyst', 'create_edit_opportunity')
      ).toBe(false);
      expect(
        hasOrganizationPermission(
          'opportunity_manager',
          'create_edit_opportunity'
        )
      ).toBe(true);
      expect(
        hasOrganizationPermission('opportunity_manager', 'manage_member_roles')
      ).toBe(false);
      expect(
        hasOrganizationPermission('campaign_manager', 'create_edit_campaign')
      ).toBe(true);
      expect(
        hasOrganizationPermission('campaign_manager', 'manage_member_roles')
      ).toBe(false);
    });
  });

  // =========================================================================
  // 15.2 Organization Registration & Verification Tests
  // =========================================================================
  describe('15.2 Organization Registration & Verification Workflow', () => {
    it('registers a new organization in Pending Verification and never auto-verifies on signup', () => {
      const res = registerOrganizationAccount({
        creatorUser: {
          uid: 'founder_agnikul_uid',
          email: 'srinath@agnikul.in',
          displayName: 'Srinath Ravichandran',
        },
        existingOrganizations: INITIAL_ORGANIZATION_ACCOUNTS,
        input: {
          displayName: 'Agnikul Cosmos',
          legalName: 'Agnikul Cosmos Private Limited',
          organizationType: 'Startup',
          officialWebsite: 'https://agnikul.in',
          country: 'India',
          stateRegion: 'Tamil Nadu',
          city: 'Chennai',
          description:
            'Building small satellite launch vehicles with 3D-printed rocket engines at IIT Madras Research Park.',
          industryDomain: 'Aerospace & Space Launch Vehicles',
          officialContactEmail: 'careers@agnikul.in',
          representativeName: 'Srinath Ravichandran',
          representativeDesignation: 'Co-Founder & CEO',
          representativeWorkEmail: 'srinath@agnikul.in',
          registrationIdentifier: 'CIN-U35300TN2017PTC119911',
          authorityProofSummary:
            'Official domain email and MCA CIN incorporation record.',
          submitForVerificationImmediately: true,
        },
      });

      expect(res.success).toBe(true);
      expect(res.organization?.organizationStatus).toBe('Pending Verification');
      expect(res.organization?.verificationStatus).toBe('Pending Verification');
      expect(res.organization?.verificationStatus).not.toBe('Verified');
      expect(res.ownerMembership?.role).toBe('organization_owner');
    });

    it('rejects duplicate organization registration by name', () => {
      const dupRes = registerOrganizationAccount({
        creatorUser: {
          uid: 'dup_user',
          email: 'dup@olakrutrim.com',
        },
        existingOrganizations: INITIAL_ORGANIZATION_ACCOUNTS,
        input: {
          displayName: 'Krutrim AI Systems Lab',
          organizationType: 'Startup',
          officialWebsite: 'https://www.olakrutrim.com',
          country: 'India',
          stateRegion: 'Karnataka',
          city: 'Bengaluru',
          description:
            'Duplicate registration test for Krutrim AI Systems Lab in Bengaluru.',
          industryDomain: 'AI',
          officialContactEmail: 'hr@olakrutrim.com',
          representativeName: 'Test Recruiter',
          representativeDesignation: 'HR',
          representativeWorkEmail: 'hr@olakrutrim.com',
          registrationIdentifier: 'CIN-12345',
          authorityProofSummary: 'Official HR authority proof summary.',
          submitForVerificationImmediately: true,
        },
      });

      expect(dupRes.success).toBe(false);
      expect(dupRes.errors?.displayName).toContain('already registered');
    });

    it('enforces verification document allowlist (PDF, PNG, JPEG) and 5 MB max size', () => {
      const capability = inspectVerificationStorageCapability();
      expect(capability.binaryStorageAvailable).toBe(false);
      expect(capability.storageModeLabel).toContain('Firestore');
      expect(capability.honestDisclosure).toContain('tenant-isolated metadata');

      const validPdf = validateVerificationDocumentUpload({
        organizationId: 'org-krutrim-ai-labs',
        fileName: 'incorporation_certificate.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 1_200_000,
        documentCategory: 'Registration Certificate',
        referenceCodeOrSummary: 'CIN U62099KA2023PTC172891',
        actorUser: krutrimOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
      });
      expect(validPdf.valid).toBe(true);

      const invalidExe = validateVerificationDocumentUpload({
        organizationId: 'org-krutrim-ai-labs',
        fileName: 'script.exe',
        mimeType: 'application/x-msdownload',
        fileSizeBytes: 100_000,
        documentCategory: 'Registration Certificate',
        referenceCodeOrSummary: 'Invalid executable',
        actorUser: krutrimOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
      });
      expect(invalidExe.valid).toBe(false);

      const oversizedPdf = validateVerificationDocumentUpload({
        organizationId: 'org-krutrim-ai-labs',
        fileName: 'huge.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 6 * 1024 * 1024,
        documentCategory: 'Registration Certificate',
        referenceCodeOrSummary: 'Oversized PDF',
        actorUser: krutrimOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
      });
      expect(oversizedPdf.valid).toBe(false);
    });

    it('requires mandatory reason when Admin requests more info, rejects, or suspends an organization, and supports organization response', () => {
      const missingReason = executeAdminOrganizationVerificationDecision({
        organization: krutrimOrg,
        adminActor: platformAdmin,
        decision: 'request_more_info',
        decisionReason: '',
      });
      expect(missingReason.success).toBe(false);

      const infoReq = executeAdminOrganizationVerificationDecision({
        organization: krutrimOrg,
        adminActor: platformAdmin,
        decision: 'request_more_info',
        decisionReason:
          'Please provide DPIIT Startup India recognition ID or MCA master data link.',
      });
      expect(infoReq.success).toBe(true);
      expect(infoReq.updatedOrganization?.verificationStatus).toBe(
        'Needs More Information'
      );
      expect(infoReq.updatedOrganization?.organizationStatus).toBe(
        'Verification Needs Attention'
      );

      // Organization responds to verification request
      const responded = submitOrRespondOrganizationVerification({
        organization: infoReq.updatedOrganization!,
        actorUser: krutrimOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        authorityProofSummary:
          'MCA CIN U62099KA2023PTC172891 and official university-recruiting@olakrutrim.com verified.',
        responseNotes:
          'Attached MCA master data reference and careers portal URL.',
      });
      expect(responded.success).toBe(true);
      expect(responded.updatedOrganization?.verificationStatus).toBe(
        'Pending Verification'
      );

      // Admin approves verification
      const approved = executeAdminOrganizationVerificationDecision({
        organization: responded.updatedOrganization!,
        adminActor: platformAdmin,
        decision: 'approve_verified',
        decisionReason: 'Verified corporate identity and domain.',
      });
      expect(approved.success).toBe(true);
      expect(approved.updatedOrganization?.verificationStatus).toBe('Verified');
      expect(approved.updatedOrganization?.organizationStatus).toBe('Verified');
    });
  });

  // =========================================================================
  // 15.3 Opportunity Submission & Editorial Workflow Tests
  // =========================================================================
  describe('15.3 Opportunity Submission & Editorial Moderation Workflow', () => {
    it('blocks direct publishing by any organization (even Verified organizations) and routes submissions to pending_review', () => {
      const directPublishAttempt = saveOrSubmitOrganizationOpportunity({
        organization: isroOrg,
        actorUser: isroOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        targetAction: 'attempt_direct_publish',
        input: {
          title: 'ISRO Satellite Telemetry Fellowship 2027',
          category: 'Fellowships',
          classification: 'Research Fellowship',
          summary:
            'Contribute to satellite telemetry signal processing and orbital ground-station software at NRSC Hyderabad.',
          eligibleStages: ['Final Year', 'Recent Graduate'],
          eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.'],
          eligibleBatches: [2026, 2027],
          applicationUrl: 'https://www.nrsc.gov.in/fellowship-2027',
          officialSourceUrl: 'https://www.nrsc.gov.in/fellowship-2027',
          deadline: '2026-12-20',
          location: 'Hyderabad',
          compensation: '₹45,000 / month',
        },
      });
      expect(directPublishAttempt.success).toBe(false);
      expect(directPublishAttempt.errors?.form).toContain(
        'cannot publish opportunities directly'
      );

      const validSubmit = saveOrSubmitOrganizationOpportunity({
        organization: isroOrg,
        actorUser: isroOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        targetAction: 'submit_for_review',
        allOpportunities: INITIAL_OPPORTUNITIES,
        input: {
          title: 'ISRO Satellite Telemetry Fellowship 2027',
          category: 'Fellowships',
          classification: 'Research Fellowship',
          summary:
            'Contribute to satellite telemetry signal processing and orbital ground-station software at NRSC Hyderabad.',
          eligibleStages: ['Final Year', 'Recent Graduate'],
          eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.'],
          eligibleBatches: [2026, 2027],
          applicationUrl: 'https://www.nrsc.gov.in/fellowship-2027',
          officialSourceUrl: 'https://www.nrsc.gov.in/fellowship-2027',
          deadline: '2026-12-20',
          location: 'Hyderabad',
          compensation: '₹45,000 / month',
        },
      });
      expect(validSubmit.success).toBe(true);
      expect(validSubmit.submission?.workflowState).toBe('pending_review');
      expect(validSubmit.canonicalOpportunity?.status).toBe('pending_review');
    });

    it('detects material changes on published opportunities and preserves canonical ID so student bookmarks/tracker entries never break', () => {
      const allSubmissions = buildInitialOrganizationSubmissions();
      const publishedSub = allSubmissions[0]!;
      const existingOpp = INITIAL_OPPORTUNITIES.find(
        (o) => o.id === publishedSub.id
      )!;

      const diffCheck = detectMaterialChangesOnPublishedOpportunity(
        existingOpp,
        {
          deadline: '2026-12-31',
          applicationUrl: 'https://www.nrsc.gov.in/new-portal-link',
        }
      );
      expect(diffCheck.hasMaterialChanges).toBe(true);
      expect(diffCheck.changedFields.length).toBeGreaterThanOrEqual(2);

      const edited = saveOrSubmitOrganizationOpportunity({
        organization: isroOrg,
        actorUser: isroOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        targetAction: 'submit_for_review',
        existingSubmission: publishedSub,
        existingOpportunityRecord: existingOpp,
        input: {
          ...publishedSub,
          deadline: '2026-12-31',
        },
      });
      expect(edited.success).toBe(true);
      expect(edited.submission?.id).toBe(publishedSub.id);
      expect(edited.canonicalOpportunity?.id).toBe(existingOpp.id);
      expect(
        edited.canonicalOpportunity?.materialChangePending
      ).not.toBeNull();
    });

    it('supports Admin request_changes and Admin approve_and_publish', () => {
      const allSubmissions = buildInitialOrganizationSubmissions();
      const pendingSub = allSubmissions.find(
        (s) => s.id === 'opp-org-krutrim-ml-intern-2027'
      )!;

      const changesReq = executeAdminReviewOnOrgSubmission({
        submission: pendingSub,
        adminActor: platformAdmin,
        action: 'request_changes',
        feedbackForOrganization:
          'Please clarify whether 2027 batch students require a 6-month NOC from their university.',
      });
      expect(changesReq.success).toBe(true);
      expect(changesReq.updatedSubmission?.workflowState).toBe('needs_changes');
      expect(changesReq.updatedSubmission?.reviewerFeedback).toContain('NOC');

      const published = executeAdminReviewOnOrgSubmission({
        submission: changesReq.updatedSubmission!,
        adminActor: platformAdmin,
        action: 'approve_and_publish',
        feedbackForOrganization: 'Verified and approved for live student discovery.',
      });
      expect(published.success).toBe(true);
      expect(published.updatedSubmission?.workflowState).toBe('published');
      expect(published.updatedOpportunity?.status).toBe('published');
    });
  });

  // =========================================================================
  // 15.4 Public Profile & Legal Identity Re-Verification Tests
  // =========================================================================
  describe('15.4 Public & Private Organization Profile Management', () => {
    it('exposes only public-approved fields on /organizations/[slug] and hides internal verification notes and representative phone/work email', () => {
      const publicView = buildPublicOrganizationProfileView({
        organization: isroOrg,
        allOpportunities: INITIAL_OPPORTUNITIES,
      });
      expect(publicView).not.toBeNull();
      expect(publicView?.isVerified).toBe(true);
      expect(
        'internalReviewerNotes' in
          (publicView as unknown as Record<string, unknown>)
      ).toBe(false);
      expect(
        'registrationIdentifier' in
          (publicView as unknown as Record<string, unknown>)
      ).toBe(false);
    });

    it('preserves Verified status on harmless description edits, but triggers Pending Verification when legal identity or official website changes', () => {
      const harmlessUpdate = updateOrganizationProfileByMember({
        organization: isroOrg,
        actorUser: isroOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        updates: {
          description:
            'Updated public summary for ISRO NRSC student research and remote sensing training programs in Hyderabad.',
        },
      });
      expect(harmlessUpdate.success).toBe(true);
      expect(harmlessUpdate.triggeredReverification).toBe(false);
      expect(harmlessUpdate.updatedOrganization?.verificationStatus).toBe(
        'Verified'
      );

      const identityChange = updateOrganizationProfileByMember({
        organization: isroOrg,
        actorUser: isroOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        updates: {
          legalName: 'Changed Legal Entity Name',
          officialWebsite: 'https://changed-domain.example.org',
        },
      });
      expect(identityChange.success).toBe(true);
      expect(identityChange.triggeredReverification).toBe(true);
      expect(identityChange.updatedOrganization?.verificationStatus).toBe(
        'Pending Verification'
      );
    });
  });

  // =========================================================================
  // 15.5 Team Member, Invitation & Account Deletion Ownership Tests
  // =========================================================================
  describe('15.5 Team Members, Invitations, Last Owner Protection & Account Deletion', () => {
    it('creates invitations, rejects email mismatches or expired invitations, and activates membership on valid acceptance', () => {
      const inviteRes = createOrganizationInvitation({
        organization: isroOrg,
        actorUser: isroOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        existingInvitations: [],
        invitedEmail: 'scientist.coord@nrsc.gov.in',
        assignedRole: 'opportunity_manager',
      });
      expect(inviteRes.success).toBe(true);
      const createdInvite = inviteRes.invitation!;

      // Reject acceptance by wrong email
      const wrongAccept = acceptOrganizationInvitation({
        invitation: createdInvite,
        authenticatedUser: {
          uid: 'imposter_uid',
          email: 'imposter@gmail.com',
          displayName: 'Imposter',
        },
      });
      expect(wrongAccept.success).toBe(false);
      expect(wrongAccept.error).toContain('mismatch');

      // Valid acceptance
      const validAccept = acceptOrganizationInvitation({
        invitation: createdInvite,
        authenticatedUser: {
          uid: 'scientist_uid_1',
          email: 'scientist.coord@nrsc.gov.in',
          displayName: 'Dr. R. Sharma',
        },
      });
      expect(validAccept.success).toBe(true);
      expect(validAccept.newMembership?.role).toBe('opportunity_manager');
      expect(validAccept.newMembership?.status).toBe('active');
    });

    it('enforces Last Owner Protection when attempting to demote or remove the last active Organization Owner', () => {
      const revokeLastOwner = updateOrRevokeOrganizationMember({
        organizationId: 'org-isro-nrsc',
        actorUser: isroOwnerUser,
        targetMemberId: 'org-isro-nrsc_primary-owner',
        newRoleOrRevoke: 'revoke',
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
      });
      expect(revokeLastOwner.success).toBe(false);
      expect(revokeLastOwner.error).toContain('Last Owner Protection');

      const demoteLastOwner = updateOrRevokeOrganizationMember({
        organizationId: 'org-isro-nrsc',
        actorUser: isroOwnerUser,
        targetMemberId: 'org-isro-nrsc_primary-owner',
        newRoleOrRevoke: 'viewer',
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
      });
      expect(demoteLastOwner.success).toBe(false);
      expect(demoteLastOwner.error).toContain('Last Owner Protection');
    });

    it('blocks personal account deletion when user is the sole Owner of an active organization, and allows deletion when non-owner', () => {
      const soleOwnerDeletion = evaluateAccountDeletionOrganizationOwnership({
        uid: 'seed-owner-krutrim',
        email: 'university-recruiting@olakrutrim.com',
        organizations: INITIAL_ORGANIZATION_ACCOUNTS,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
      });
      expect(soleOwnerDeletion.canProceedWithDeletion).toBe(false);
      expect(soleOwnerDeletion.blockingOrganizations).toHaveLength(1);
      expect(soleOwnerDeletion.blockingOrganizations[0]?.displayName).toContain(
        'Krutrim'
      );

      // Non-owner member can delete their personal account cleanly
      const membershipsWithAnalyst = [
        ...INITIAL_ORGANIZATION_MEMBERSHIPS,
        {
          id: 'org-krutrim-ai-labs_analyst-1',
          organizationId: 'org-krutrim-ai-labs',
          uid: 'analyst_uid_1',
          email: 'analyst@olakrutrim.com',
          displayName: 'Analyst Member',
          role: 'analyst' as const,
          status: 'active' as const,
          joinedAt: '2026-11-02 10:00 IST',
          updatedAt: '2026-11-02 10:00 IST',
          invitedByUid: 'seed-owner-krutrim',
        },
      ];
      const analystDeletion = evaluateAccountDeletionOrganizationOwnership({
        uid: 'analyst_uid_1',
        email: 'analyst@olakrutrim.com',
        organizations: INITIAL_ORGANIZATION_ACCOUNTS,
        memberships: membershipsWithAnalyst,
      });
      expect(analystDeletion.canProceedWithDeletion).toBe(true);
      expect(analystDeletion.membershipsToRevoke).toHaveLength(1);
    });
  });

  // =========================================================================
  // 15.6 Campaign & Analytics Tests
  // =========================================================================
  describe('15.6 Campaigns & Organization-Scoped Analytics', () => {
    it('prevents associating opportunities belonging to another organization and requires admin approval to publish campaigns', () => {
      const allSubmissions = buildInitialOrganizationSubmissions();
      const iitmSubmissionId = allSubmissions.find(
        (s) => s.organizationId === 'org-iit-madras-nptel'
      )!.id;

      const crossOrgCampaign = createOrUpdateOrganizationCampaign({
        organization: isroOrg,
        actorUser: isroOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        targetAction: 'submit_for_review',
        organizationSubmissions: allSubmissions,
        input: {
          title: 'Invalid Cross-Org Campaign',
          description:
            'Attempting to attach an IIT Madras opportunity to an ISRO campaign.',
          campaignType: 'University Research Fellowship',
          associatedOpportunityIds: [iitmSubmissionId],
          startDate: '2026-11-05',
          endDate: '2026-12-31',
          applicationInstructions: 'Apply online.',
          officialCampaignUrl: 'https://www.nrsc.gov.in',
        },
      });
      expect(crossOrgCampaign.success).toBe(false);
      expect(crossOrgCampaign.errors?.associatedOpportunityIds).toContain(
        'does not belong to'
      );

      // Valid campaign submission lands in Pending Review (never directly Published)
      const isroSubId = allSubmissions.find(
        (s) => s.organizationId === 'org-isro-nrsc'
      )!.id;
      const validCampaign = createOrUpdateOrganizationCampaign({
        organization: isroOrg,
        actorUser: isroOwnerUser,
        memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
        targetAction: 'submit_for_review',
        organizationSubmissions: allSubmissions,
        input: {
          title: 'ISRO Winter Geospatial Fellowship Cohort 2027',
          description:
            'Winter research cohort for geospatial machine learning and earth observation systems.',
          campaignType: 'University Research Fellowship',
          associatedOpportunityIds: [isroSubId],
          startDate: '2026-11-05',
          endDate: '2027-01-31',
          applicationInstructions: 'Apply via NRSC portal.',
          officialCampaignUrl: 'https://www.nrsc.gov.in',
        },
      });
      expect(validCampaign.success).toBe(true);
      expect(validCampaign.campaign?.status).toBe('Pending Review');
      expect(validCampaign.campaign?.publicVisibility).toBe(false);

      // Public campaign page is null before Admin publishes it
      expect(
        buildPublicCampaignPageView({
          campaign: validCampaign.campaign!,
          organization: isroOrg,
          allOpportunities: INITIAL_OPPORTUNITIES,
        })
      ).toBeNull();

      // Admin approves and publishes campaign
      const adminPublished = executeAdminCampaignModeration({
        campaign: validCampaign.campaign!,
        adminActor: platformAdmin,
        decision: 'approve_and_publish',
        reason: 'Verified official ISRO campaign.',
      });
      expect(adminPublished.success).toBe(true);
      const publicView = buildPublicCampaignPageView({
        campaign: adminPublished.updatedCampaign!,
        organization: isroOrg,
        allOpportunities: INITIAL_OPPORTUNITIES,
      });
      expect(publicView).not.toBeNull();
      expect(publicView?.campaign.status).toBe('Published');
    });

    it('computes organization-scoped analytics accurately with zero cross-org leakage and honest telemetry disclosure', () => {
      const allSubmissions = buildInitialOrganizationSubmissions();
      const allCampaigns = buildInitialOrganizationCampaigns();

      const isroAnalytics = computeOrganizationAnalytics({
        organizationId: 'org-isro-nrsc',
        submissions: allSubmissions,
        campaigns: allCampaigns,
      });
      expect(isroAnalytics.organizationId).toBe('org-isro-nrsc');
      expect(isroAnalytics.submissionCounts.total).toBe(1);
      expect(isroAnalytics.submissionCounts.published).toBe(1);
      expect(isroAnalytics.engagementDisclosure.detailViewsStatus).toBe(
        'Not available'
      );
      expect(
        isroAnalytics.engagementDisclosure.officialLinkClicksStatus
      ).toBe('Not available');
      expect(isroAnalytics.engagementDisclosure.privacyGuarantee).toContain(
        'Student privacy lock active'
      );

      const dashboardMetrics = computeOrganizationDashboardMetrics({
        organizationId: 'org-krutrim-ai-labs',
        submissions: allSubmissions,
        campaigns: allCampaigns,
      });
      expect(dashboardMetrics.pendingReview).toBe(1);
      expect(dashboardMetrics.publishedOpportunities).toBe(0);
    });
  });

  // =========================================================================
  // 15.7 Regression Tests (Public Homepage, Student Discovery, Admin Console)
  // =========================================================================
  describe('15.7 Regression & Platform Integrity', () => {
    it('keeps public student opportunity feed intact and never leaks unapproved organization drafts into public discovery', () => {
      const allSubmissions = buildInitialOrganizationSubmissions();
      const pendingIds = allSubmissions
        .filter((s) => s.workflowState !== 'published')
        .map((s) => s.id);

      const publicPublishedOpps = INITIAL_OPPORTUNITIES.filter(
        (o) => (o.status ?? 'published') === 'published'
      );
      for (const id of pendingIds) {
        expect(publicPublishedOpps.some((o) => o.id === id)).toBe(false);
      }
      expect(iitmOrg.verificationStatus).toBe('Verified');
    });
  });
});
