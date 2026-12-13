import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildOrganizationDashboardActions,
  buildSanitizedDraftPreview,
  createEmptyOpportunityStudioDraft,
  findEarliestOpportunityStepWithErrors,
  getOpportunityStepErrorCounts,
  OPPORTUNITY_STUDIO_STEPS,
  parseCommaSeparatedList,
  parseGraduationYearsInput,
  validateOpportunityStudioDraft,
} from '@/lib/organizations/opportunity-studio';
import {
  hasOrganizationPermission,
  saveOrSubmitOrganizationOpportunity,
  type OrganizationAccount,
  type OrganizationCampaignRecord,
  type OrganizationMemberRecord,
  type OrganizationOpportunitySubmission,
} from '@/lib/organizations/organization-engine';

function makeFixtureOrg(
  overrides: Partial<OrganizationAccount> = {}
): OrganizationAccount {
  return {
    id: 'org-fixture-alpha',
    slug: 'fixture-alpha-labs',
    legalName: 'Fixture Alpha Research Laboratories Pvt Ltd',
    displayName: 'Fixture Alpha Labs',
    organizationType: 'Company',
    officialWebsite: 'https://alpha-fixture.example.org',
    description:
      'Isolated test fixture organization for verifying D05.03 and D05.04 workflows.',
    country: 'India',
    stateRegion: 'Karnataka',
    city: 'Bengaluru',
    officialContactEmail: 'talent@alpha-fixture.example.org',
    publicContactInfo: 'talent@alpha-fixture.example.org',
    industryDomain: 'Systems Engineering',
    representativeName: 'Ananya Rao',
    representativeDesignation: 'Engineering Lead',
    representativeWorkEmail: 'ananya@alpha-fixture.example.org',
    registrationIdentifier: 'U72900KA2022PTC000001',
    authorityProofSummary: 'Authorized by company director.',
    verificationStatus: 'Verified',
    organizationStatus: 'Verified',
    createdByUid: 'uid-owner-a',
    createdAt: '2026-10-01 10:00 IST',
    updatedAt: '2026-10-02 10:00 IST',
    ...overrides,
  };
}

function makeFixtureMember(
  overrides: Partial<OrganizationMemberRecord> = {}
): OrganizationMemberRecord {
  return {
    id: 'org-fixture-alpha_uid-owner-a',
    organizationId: 'org-fixture-alpha',
    uid: 'uid-owner-a',
    email: 'ananya@alpha-fixture.example.org',
    displayName: 'Ananya Rao',
    role: 'organization_owner',
    status: 'active',
    joinedAt: '2026-10-01 10:00 IST',
    updatedAt: '2026-10-01 10:00 IST',
    ...overrides,
  };
}

function makeFixtureSubmission(
  overrides: Partial<OrganizationOpportunitySubmission> = {}
): OrganizationOpportunitySubmission {
  return {
    id: 'opp-fixture-1',
    organizationId: 'org-fixture-alpha',
    organizationName: 'Fixture Alpha Labs',
    title: 'Systems Verification Internship',
    category: 'Internships',
    classification: 'Summer Internship',
    summary:
      'Hands-on internship building verification tooling and distributed test harnesses with mentorship.',
    tags: ['Systems', 'Testing'],
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech', 'M.Tech'],
    eligibleBranches: ['Computer Science'],
    eligibleBatches: [2027, 2028],
    maxExperienceMonths: 6,
    requiredSkills: ['TypeScript', 'Linux'],
    locationRestrictions: 'Pan-India',
    otherEligibilityCriteria: '',
    requiredExam: '',
    applicationUrl: 'https://alpha-fixture.example.org/apply',
    openingDate: '2026-12-01',
    assessmentDate: '2026-12-20',
    applicationFee: 'No application fee',
    deadline: '2026-12-18',
    deadlineType: 'Officially announced',
    applicationInstructions: 'Submit resume via official careers link.',
    selectionProcess: 'Resume Screen -> Technical Assessment -> Interview',
    requiredDocuments: ['Resume / CV'],
    workMode: 'Hybrid',
    location: 'Bengaluru, Karnataka',
    compensation: 'INR 35,000/month',
    compensationType: 'Stipend',
    duration: '10 weeks',
    benefits: 'Mentorship and relocation assistance',
    importantDates: 'Interviews in early January',
    officialSourceUrl: 'https://alpha-fixture.example.org/careers/internships',
    sourcePublicationDate: '2026-12-01',
    supportingReferences: '',
    clarificationContact: 'private-hr-desk@alpha-fixture.example.org',
    notesForReviewer: 'INTERNAL-REVIEWER-SECRET-TOKEN-991',
    workflowState: 'published',
    submittedByUid: 'uid-owner-a',
    submittedByEmail: 'ananya@alpha-fixture.example.org',
    submittedAt: '2026-12-01 09:00 IST',
    updatedAt: '2026-12-02 09:00 IST',
    revisionNumber: 1,
    ...overrides,
  };
}

describe('D05.04 Opportunity Creation Studio — Empty Defaults, Graduation Years, Privacy & Moderation', () => {
  test('initializes strictly empty opportunity drafts with zero fabricated dates, stipends, qualifications or benefits', () => {
    const draft = createEmptyOpportunityStudioDraft();

    expect(draft.title).toBe('');
    expect(draft.classification).toBe('');
    expect(draft.summary).toBe('');
    expect(draft.openingDate).toBe('');
    expect(draft.assessmentDate).toBe('');
    expect(draft.deadline).toBe('');
    expect(draft.importantDates).toBe('');
    expect(draft.sourcePublicationDate).toBe('');
    expect(draft.compensation).toBe('');
    expect(draft.compensationType).toBeUndefined();
    expect(draft.applicationFee).toBe('');
    expect(draft.duration).toBe('');
    expect(draft.benefits).toBe('');
    expect(draft.eligibleStages).toEqual([]);
    expect(draft.eligibleDegrees).toEqual([]);
    expect(draft.eligibleBranches).toEqual([]);
    expect(draft.eligibleBatches).toEqual([]);
    expect(draft.maxExperienceMonths).toBeUndefined();
    expect(draft.requiredSkills).toEqual([]);
    expect(draft.requiredExam).toBe('');
    expect(draft.selectionProcess).toBe('');
    expect(draft.requiredDocuments).toEqual([]);
    expect(draft.tags).toEqual([]);
    expect(draft.applicationUrl).toBe('');
    expect(draft.officialSourceUrl).toBe('');
    expect(draft.notesForReviewer).toBe('');
    expect(draft.clarificationContact).toBe('');
    expect(draft.organizationChangeResponse).toBe('');
  });

  test('parses blank, whitespace, deduplicated, and malformed graduation years cleanly without fabricating years', () => {
    expect(parseGraduationYearsInput('')).toEqual({
      years: [],
      invalidTokens: [],
    });
    expect(parseGraduationYearsInput('   ,  ;  ')).toEqual({
      years: [],
      invalidTokens: [],
    });

    expect(parseGraduationYearsInput('2028, 2026, 2027, 2026')).toEqual({
      years: [2026, 2027, 2028],
      invalidTokens: [],
    });

    const malformed = parseGraduationYearsInput('2027, soon, 1999, 2042, 26');
    expect(malformed.years).toEqual([2027]);
    expect(malformed.invalidTokens).toEqual(['soon', '1999', '2042', '26']);
    expect(malformed.error).toContain('Invalid graduation year(s)');

    // Comma list helper trims and deduplicates case-insensitively
    expect(parseCommaSeparatedList(' B.Tech , m.tech, b.tech , , M.Sc ')).toEqual(
      ['B.Tech', 'm.tech', 'M.Sc']
    );

    // Studio validation flags blank graduation years on Step 2
    const blankCheck = validateOpportunityStudioDraft({
      form: createEmptyOpportunityStudioDraft(),
      degreesText: '',
      branchesText: '',
      batchesText: '   ',
      skillsText: '',
      tagsText: '',
      documentsText: '',
    });
    expect(blankCheck.valid).toBe(false);
    expect(blankCheck.parsed.eligibleBatches).toEqual([]);
    expect(blankCheck.errors.eligibleBatches).toBeDefined();
    expect(blankCheck.stepErrorCounts[2]).toBeGreaterThanOrEqual(3);
    expect(blankCheck.earliestErrorStep).toBe(1);

    // Malformed graduation year surfaces specific error on Step 2
    const invalidBatchCheck = validateOpportunityStudioDraft({
      form: {
        ...createEmptyOpportunityStudioDraft(),
        title: 'Embedded Systems Internship',
        classification: 'Internship',
        summary:
          'Build firmware verification suites and real-time telemetry diagnostics with our team.',
        eligibleStages: ['Third Year'],
        applicationUrl: 'https://alpha-fixture.example.org/apply',
        deadline: '2027-01-15',
        location: 'Bengaluru',
        compensation: 'INR 25,000/month',
        officialSourceUrl: 'https://alpha-fixture.example.org/notice',
      },
      degreesText: 'B.Tech',
      branchesText: '',
      batchesText: '2027, TBD',
      skillsText: '',
      tagsText: '',
      documentsText: '',
    });
    expect(invalidBatchCheck.valid).toBe(false);
    expect(invalidBatchCheck.errors.eligibleBatches).toContain('TBD');
    expect(invalidBatchCheck.earliestErrorStep).toBe(2);
  });

  test('sanitizes draft live preview so private reviewer notes, change responses and internal contacts never leak', () => {
    const preview = buildSanitizedDraftPreview({
      organizationName: 'Fixture Alpha Labs',
      organizationVerified: false,
      form: {
        ...createEmptyOpportunityStudioDraft(),
        title: 'Quantum Control Research Fellowship',
        category: 'Research',
        classification: 'Fellowship',
        summary:
          'Ten-week mentored research fellowship in pulse optimization and cryogenic instrumentation.',
        deadline: '2027-02-20',
        assessmentDate: '2027-03-01',
        applicationFee: 'No application fee',
        compensation: 'INR 30,000/month',
        location: 'Bengaluru',
        workMode: 'On-site',
        requiredExam: 'GATE (optional)',
        selectionProcess: 'SOP Review -> Technical Interview',
        notesForReviewer: 'SECRET-MODERATOR-NOTE-DO-NOT-DISPLAY',
        organizationChangeResponse: 'INTERNAL-RESUBMISSION-NOTE-441',
        clarificationContact: 'confidential-dean@alpha-fixture.example.org',
        reviewerFeedback: 'PRIVATE-FEEDBACK-XYZ',
        rejectionReason: 'PRIVATE-REJECTION-REASON',
        submittedByEmail: 'internal-staff@alpha-fixture.example.org',
      },
      degreesText: 'B.Tech, M.Sc',
      branchesText: 'Physics, ECE',
      batchesText: '2027, 2028',
      skillsText: 'Python',
      tagsText: 'Quantum',
      documentsText: 'Resume, Transcript',
      isEditingExisting: false,
    });

    expect(preview.publicationBadge).toBe('Draft · not published');
    expect(preview.organizationVerified).toBe(false);
    expect(preview.assessmentDate).toBe('2027-03-01');
    expect(preview.applicationFee).toBe('No application fee');
    expect(preview.requiredExam).toBe('GATE (optional)');
    expect(preview.requiredDocuments).toEqual(['Resume', 'Transcript']);
    expect(preview.eligibleBatches).toEqual([2027, 2028]);

    const serialized = JSON.stringify(preview);
    expect(serialized).not.toContain('SECRET-MODERATOR-NOTE-DO-NOT-DISPLAY');
    expect(serialized).not.toContain('INTERNAL-RESUBMISSION-NOTE-441');
    expect(serialized).not.toContain(
      'confidential-dean@alpha-fixture.example.org'
    );
    expect(serialized).not.toContain('PRIVATE-FEEDBACK-XYZ');
    expect(serialized).not.toContain('PRIVATE-REJECTION-REASON');
    expect(serialized).not.toContain('internal-staff@alpha-fixture.example.org');
    expect(serialized).not.toContain('notesForReviewer');
    expect(serialized).not.toContain('clarificationContact');
    expect(serialized).not.toContain('organizationChangeResponse');
  });

  test('enforces step error routing, stale-draft reset hygiene, and non-bypassable moderation review', () => {
    expect(OPPORTUNITY_STUDIO_STEPS.map((s) => s.step)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    expect(
      findEarliestOpportunityStepWithErrors({
        officialSourceUrl: 'bad url',
        assessmentDate: 'bad date',
      })
    ).toBe(3);
    expect(
      getOpportunityStepErrorCounts({
        title: 'err',
        applicationFee: 'err',
        officialSourceUrl: 'err',
      })
    ).toEqual({ 1: 1, 2: 0, 3: 1, 4: 0, 5: 1, 6: 0 });

    const verifiedOrg = makeFixtureOrg();
    const unverifiedOrg = makeFixtureOrg({
      id: 'org-unverified',
      verificationStatus: 'Not Submitted',
      organizationStatus: 'Draft',
    });
    const ownerMember = makeFixtureMember();
    const unverifiedOwner = makeFixtureMember({
      id: 'org-unverified_uid-owner-a',
      organizationId: 'org-unverified',
    });
    const viewerMember = makeFixtureMember({
      id: 'org-fixture-alpha_uid-viewer-1',
      uid: 'uid-viewer-1',
      email: 'viewer@alpha-fixture.example.org',
      role: 'viewer',
    });

    const validInput = {
      ...makeFixtureSubmission(),
      id: undefined,
    };

    // Direct publish is ALWAYS rejected (403) even for a Verified Owner
    const directPublish = saveOrSubmitOrganizationOpportunity({
      organization: verifiedOrg,
      actorUser: { uid: ownerMember.uid, email: ownerMember.email },
      memberships: [ownerMember],
      input: validInput,
      targetAction: 'attempt_direct_publish',
    });
    expect(directPublish.success).toBe(false);
    expect(directPublish.errors?.form).toContain('403');

    // Verified Owner submitting for review enters pending_review, NEVER published
    const submitted = saveOrSubmitOrganizationOpportunity({
      organization: verifiedOrg,
      actorUser: { uid: ownerMember.uid, email: ownerMember.email },
      memberships: [ownerMember],
      input: validInput,
      targetAction: 'submit_for_review',
    });
    expect(submitted.success).toBe(true);
    expect(submitted.submission?.workflowState).toBe('pending_review');
    expect(submitted.canonicalOpportunity?.lifecycleState).toBe('needs_review');
    expect(submitted.canonicalOpportunity?.status).not.toBe('Live');

    // Unverified org can save drafts, but cannot submit for moderation review yet
    const unverifiedDraft = saveOrSubmitOrganizationOpportunity({
      organization: unverifiedOrg,
      actorUser: { uid: unverifiedOwner.uid, email: unverifiedOwner.email },
      memberships: [unverifiedOwner],
      input: validInput,
      targetAction: 'save_draft',
    });
    expect(unverifiedDraft.success).toBe(true);
    expect(unverifiedDraft.submission?.workflowState).toBe('draft');

    const unverifiedSubmit = saveOrSubmitOrganizationOpportunity({
      organization: unverifiedOrg,
      actorUser: { uid: unverifiedOwner.uid, email: unverifiedOwner.email },
      memberships: [unverifiedOwner],
      input: validInput,
      targetAction: 'submit_for_review',
    });
    expect(unverifiedSubmit.success).toBe(false);

    // Viewer role is blocked from creating or editing drafts
    const viewerAttempt = saveOrSubmitOrganizationOpportunity({
      organization: verifiedOrg,
      actorUser: { uid: viewerMember.uid, email: viewerMember.email },
      memberships: [ownerMember, viewerMember],
      input: validInput,
      targetAction: 'save_draft',
    });
    expect(viewerAttempt.success).toBe(false);

    // Cross-tenant edit attempt is blocked with 403
    const otherOrgSubmission = makeFixtureSubmission({
      id: 'opp-other-tenant',
      organizationId: 'org-tenant-beta',
      organizationName: 'Tenant Beta Corp',
    });
    const crossTenantEdit = saveOrSubmitOrganizationOpportunity({
      organization: verifiedOrg,
      actorUser: { uid: ownerMember.uid, email: ownerMember.email },
      memberships: [ownerMember],
      input: validInput,
      targetAction: 'save_draft',
      existingSubmission: otherOrgSubmission,
    });
    expect(crossTenantEdit.success).toBe(false);
    expect(crossTenantEdit.errors?.form).toContain('Cross-tenant write blocked');

    // Workspace source guards: reset stale draft fields on org switch & new opportunity, gate final submit to Step 6
    const workspaceSrc = fs.readFileSync(
      path.join(process.cwd(), 'components', 'OrganizationPortalWorkspace.tsx'),
      'utf8'
    );
    expect(workspaceSrc).toContain("setOppDegreesText('')");
    expect(workspaceSrc).toContain("setOppBranchesText('')");
    expect(workspaceSrc).toContain("setOppBatchesText('')");
    expect(workspaceSrc).toContain("setOppSkillsText('')");
    expect(workspaceSrc).toContain("setOppTagsText('')");
    expect(workspaceSrc).toContain("setOppDocumentsText('')");
    expect(workspaceSrc).toContain('wizardStep !== 6');
  });
});

describe('D05.03 Action-First Organization Dashboard — Tenant Isolation, Priorities & Role Controls', () => {
  test('prioritizes requested changes, verification attention, urgent deadlines, and pending reviews strictly within active tenant', () => {
    const orgA = makeFixtureOrg({
      id: 'org-alpha',
      verificationStatus: 'Pending Verification',
      organizationStatus: 'Pending Verification',
    });
    const memberOwner = makeFixtureMember({
      organizationId: 'org-alpha',
      role: 'organization_owner',
    });
    const memberViewer = makeFixtureMember({
      organizationId: 'org-alpha',
      uid: 'uid-viewer',
      role: 'viewer',
    });

    const submissions: OrganizationOpportunitySubmission[] = [
      makeFixtureSubmission({
        id: 'sub-changes',
        organizationId: 'org-alpha',
        title: 'AI Systems Research Track',
        workflowState: 'needs_changes',
        reviewerFeedback: 'Clarify official stipend range and add source URL.',
        deadline: '2026-12-28',
      }),
      makeFixtureSubmission({
        id: 'sub-urgent-live',
        organizationId: 'org-alpha',
        title: 'Embedded Firmware Apprenticeship',
        workflowState: 'published',
        deadline: '2026-12-16',
      }),
      makeFixtureSubmission({
        id: 'sub-pending',
        organizationId: 'org-alpha',
        title: 'Cloud Infrastructure Fellowship',
        workflowState: 'pending_review',
        deadline: '2026-12-30',
      }),
      makeFixtureSubmission({
        id: 'sub-tenant-b-secret',
        organizationId: 'org-beta-other',
        organizationName: 'Other Org Beta',
        title: 'CONFIDENTIAL TENANT B LISTING',
        workflowState: 'needs_changes',
        reviewerFeedback: 'TENANT B FEEDBACK SHOULD NEVER APPEAR',
        deadline: '2026-12-14',
      }),
    ];

    const campaigns: OrganizationCampaignRecord[] = [
      {
        id: 'camp-a',
        organizationId: 'org-alpha',
        organizationName: orgA.displayName,
        slug: 'winter-2026-drive',
        title: 'Winter 2026 Engineering Drive',
        description: 'Official seasonal recruitment drive.',
        campaignType: 'Summer Internship Program',
        associatedOpportunityIds: ['sub-urgent-live'],
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        applicationInstructions: 'Apply via official links.',
        officialCampaignUrl: 'https://alpha-fixture.example.org/winter',
        status: 'Published',
        createdByUid: memberOwner.uid,
        createdAt: '2026-12-01',
        updatedAt: '2026-12-01',
      },
      {
        id: 'camp-beta',
        organizationId: 'org-beta-other',
        organizationName: 'Other Org Beta',
        slug: 'beta-drive',
        title: 'TENANT B CAMPAIGN',
        description: 'Should be isolated.',
        campaignType: 'Campus Hiring Drive',
        associatedOpportunityIds: [],
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        applicationInstructions: 'N/A',
        officialCampaignUrl: 'https://beta.example.org',
        status: 'Published',
        createdByUid: 'uid-beta',
        createdAt: '2026-12-01',
        updatedAt: '2026-12-01',
      },
    ];

    const ownerSummary = buildOrganizationDashboardActions({
      organization: orgA,
      membership: memberOwner,
      submissions,
      campaigns,
      canCreateEditOpportunity: hasOrganizationPermission(
        memberOwner.role,
        'create_edit_opportunity'
      ),
      referenceDateIso: '2026-12-12',
    });

    // Cross-tenant isolation: zero Tenant B leaks anywhere
    const serialized = JSON.stringify(ownerSummary);
    expect(serialized).not.toContain('CONFIDENTIAL TENANT B LISTING');
    expect(serialized).not.toContain('TENANT B FEEDBACK');
    expect(serialized).not.toContain('TENANT B CAMPAIGN');

    // Priority order: 1) needs_changes, 2) verification, 3) urgent deadline <= 7d, 4) pending review
    expect(ownerSummary.priorityActions[0]?.id).toBe('changes-sub-changes');
    expect(ownerSummary.priorityActions[0]?.ctaLabel).toBe('Update & Resubmit');
    expect(ownerSummary.priorityActions[0]?.detail).toContain(
      'Clarify official stipend range'
    );
    expect(ownerSummary.priorityActions[1]?.id).toBe('verif-org-alpha');
    expect(ownerSummary.priorityActions[2]?.id).toBe('deadline-sub-urgent-live');
    expect(ownerSummary.priorityActions[3]?.id).toBe('pending-review-org-alpha');

    // Upcoming deadlines sorted chronologically with urgent flag <= 7d
    expect(ownerSummary.upcomingDeadlines.map((d) => d.id)).toEqual([
      'sub-urgent-live',
      'sub-pending',
    ]);
    expect(ownerSummary.upcomingDeadlines[0]?.daysRemaining).toBe(4);
    expect(ownerSummary.upcomingDeadlines[0]?.isUrgent).toBe(true);
    expect(ownerSummary.upcomingDeadlines[1]?.isUrgent).toBe(false);

    // Role permission boundary: Viewer cannot trigger edit_submission targets
    const viewerSummary = buildOrganizationDashboardActions({
      organization: orgA,
      membership: memberViewer,
      submissions,
      campaigns,
      canCreateEditOpportunity: hasOrganizationPermission(
        memberViewer.role,
        'create_edit_opportunity'
      ),
      referenceDateIso: '2026-12-12',
    });
    expect(viewerSummary.priorityActions[0]?.ctaLabel).toBe('Review Status');
    expect(viewerSummary.priorityActions[0]?.target.kind).toBe('tab');
  });
});
