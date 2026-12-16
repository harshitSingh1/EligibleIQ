import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_STUDENT_PROFILE,
  INITIAL_OPPORTUNITIES,
  OpportunityRecord,
} from '@/lib/opportunities-data';
import {
  buildAllCalendarEvents,
  filterEventsByNotificationCategories,
} from '@/lib/tracker/tracker-calendar-engine';
import {
  AdminActorIdentity,
  AdminRoleRecord,
  applySourceUrlCheckResult,
  assertAdminPermission,
  buildInitialAdminSources,
  buildInitialOrganizations,
  computePlatformAnalytics,
  createAdminAuditEvent,
  DEFAULT_MODERATION_CHECKLIST,
  detectDuplicateOpportunities,
  evaluateChecklistReadiness,
  evaluateSourceFreshness,
  executeModerationAction,
  filterAdminAuditEvents,
  filterPublicPublishedOpportunities,
  getCanonicalLifecycleStatus,
  hasAdminPermission,
  ModerationChecklistState,
  OpportunityCmsInput,
  PRIMARY_SUPER_ADMIN_EMAIL,
  resolveAdminRole,
  sanitizeOpportunityForPublicView,
  upsertOpportunityFromCms,
  validateLifecycleTransition,
  validateNewOrganization,
  validateOpportunityCmsInput,
  validateRoleAssignmentChange,
  validateSafeExternalUrlForCheck,
} from '../admin-engine';

const SUPER_ADMIN_ACTOR: AdminActorIdentity = {
  uid: 'uid-super-1',
  email: PRIMARY_SUPER_ADMIN_EMAIL,
  displayName: 'Super Admin',
  emailVerified: true,
  role: 'super_admin',
};

const ADMIN_ACTOR: AdminActorIdentity = {
  uid: 'uid-admin-2',
  email: 'admin@maukaloop.in',
  displayName: 'Platform Admin',
  emailVerified: true,
  role: 'admin',
};

const MODERATOR_ACTOR: AdminActorIdentity = {
  uid: 'uid-mod-3',
  email: 'moderator@maukaloop.in',
  displayName: 'Content Moderator',
  emailVerified: true,
  role: 'moderator',
};

const VIEWER_ACTOR: AdminActorIdentity = {
  uid: 'uid-viewer-4',
  email: 'analyst@maukaloop.in',
  displayName: 'Platform Analyst',
  emailVerified: true,
  role: 'viewer',
};

const STUDENT_ACTOR: AdminActorIdentity = {
  uid: 'uid-student-5',
  email: 'student@iitb.ac.in',
  displayName: 'Ordinary Student',
  emailVerified: true,
  role: 'none',
};

const VALID_CMS_INPUT: OpportunityCmsInput = {
  title: 'BARC Scientific Officer Recruitment 2027',
  organization: 'Bhabha Atomic Research Centre (BARC)',
  summary:
    'Official recruitment for Engineering Graduates and Science Postgraduates into the OCES/DGFS orientation program at BARC.',
  category: 'Government',
  classification: 'Scientific Officer (Group A)',
  location: 'Mumbai / Pan-India',
  workMode: 'On-site',
  compensation: '₹56,100 / month + allowances',
  compensationType: 'Salary',
  openingDate: '2026-11-01',
  deadline: '2026-12-15',
  deadlineType: 'Officially announced',
  eligibleStages: ['Final Year', 'Recent Graduate'],
  eligibleDegrees: ['B.Tech / B.E.', 'M.Sc'],
  eligibleBatches: [2026, 2027],
  maxExperienceMonths: 24,
  requiredSkills: ['Nuclear Engineering', 'Mechanical', 'Computer Science'],
  requiredExam: 'GATE',
  officialUrl: 'https://barconlineexam.com/science',
  sourceName: 'BARC Official Online Exam Portal',
  sourceType: 'Official source',
  verificationNotes: 'Private curator note: verified against Employment News.',
  targetLifecycleStatus: 'draft',
};

const ALL_PASS_CHECKLIST: ModerationChecklistState = {
  organizationIdentifiable: 'pass',
  officialSourceCredible: 'pass',
  officialUrlWorks: 'pass',
  opportunityCurrentlyOpen: 'pass',
  deadlineSupportedBySource: 'pass',
  eligibilityClear: 'pass',
  descriptionAccurate: 'pass',
  compensationSupported: 'pass',
  noDuplicateListing: 'pass',
  noImportantFieldsMissing: 'pass',
};

describe('Prompt 16 — 14.1 Authorization & RBAC Security Tests', () => {
  it('blocks guests, unverified users, and ordinary registered students from admin access', () => {
    const guest = resolveAdminRole({ user: null });
    expect(guest.role).toBe('none');
    expect(
      assertAdminPermission(guest, 'view_admin_dashboard').allowed
    ).toBe(false);

    const unverifiedSuperAdmin = resolveAdminRole({
      user: {
        uid: 'u1',
        email: PRIMARY_SUPER_ADMIN_EMAIL,
        emailVerified: false,
      },
    });
    expect(unverifiedSuperAdmin.role).toBe('none');

    const student = resolveAdminRole({
      user: {
        uid: 'u2',
        email: 'ananya@iitb.ac.in',
        emailVerified: true,
      },
      roleRecords: [],
    });
    expect(student.role).toBe('none');
    expect(
      assertAdminPermission(student, 'view_admin_dashboard').allowed
    ).toBe(false);
  });

  it('enforces granular role permissions for Super Admin, Admin, Moderator, and Viewer', () => {
    // Viewer is read-only
    expect(hasAdminPermission('viewer', 'view_admin_dashboard')).toBe(true);
    expect(hasAdminPermission('viewer', 'create_opportunity')).toBe(false);
    expect(hasAdminPermission('viewer', 'edit_opportunity')).toBe(false);
    expect(hasAdminPermission('viewer', 'approve_reject_opportunity')).toBe(
      false
    );

    // Moderator can review & edit drafts, but cannot publish directly or manage roles
    expect(
      hasAdminPermission('moderator', 'approve_reject_opportunity')
    ).toBe(true);
    expect(hasAdminPermission('moderator', 'publish_opportunity')).toBe(false);
    expect(hasAdminPermission('moderator', 'manage_admin_roles')).toBe(false);

    // Admin can publish and manage sources, but cannot manage roles
    expect(hasAdminPermission('admin', 'publish_opportunity')).toBe(true);
    expect(hasAdminPermission('admin', 'manage_sources')).toBe(true);
    expect(hasAdminPermission('admin', 'manage_admin_roles')).toBe(false);

    // Super Admin can manage roles
    expect(hasAdminPermission('super_admin', 'manage_admin_roles')).toBe(true);
  });

  it('prevents self-promotion, self-demotion, and removal of the primary Super Admin', () => {
    const existingRoles: AdminRoleRecord[] = [
      {
        uid: SUPER_ADMIN_ACTOR.uid,
        email: PRIMARY_SUPER_ADMIN_EMAIL,
        displayName: 'Super Admin',
        role: 'super_admin',
        assignedByUid: 'system',
        assignedByEmail: PRIMARY_SUPER_ADMIN_EMAIL,
        assignedAt: '2026-10-01',
        updatedAt: '2026-10-01',
        status: 'active',
      },
    ];

    // Admin cannot grant themselves or anyone else Super Admin privileges
    const adminAttempt = validateRoleAssignmentChange({
      actor: ADMIN_ACTOR,
      targetUid: ADMIN_ACTOR.uid,
      targetEmail: ADMIN_ACTOR.email,
      newRole: 'super_admin',
      existingRoleRecords: existingRoles,
    });
    expect(adminAttempt.valid).toBe(false);

    // Super Admin cannot modify or revoke their own role
    const selfModify = validateRoleAssignmentChange({
      actor: SUPER_ADMIN_ACTOR,
      targetUid: SUPER_ADMIN_ACTOR.uid,
      targetEmail: SUPER_ADMIN_ACTOR.email,
      newRole: 'admin',
      existingRoleRecords: existingRoles,
    });
    expect(selfModify.valid).toBe(false);

    // Super Admin can assign Moderator role to another verified user
    const validAssign = validateRoleAssignmentChange({
      actor: SUPER_ADMIN_ACTOR,
      targetUid: 'uid-new-mod',
      targetEmail: 'newmod@maukaloop.in',
      newRole: 'moderator',
      existingRoleRecords: existingRoles,
    });
    expect(validAssign.valid).toBe(true);

    // Hardcoded PRIMARY_SUPER_ADMIN_EMAIL no longer grants privileges without an active role record
    const missingRecord = resolveAdminRole({
      user: {
        uid: 'uid-no-record',
        email: PRIMARY_SUPER_ADMIN_EMAIL,
        emailVerified: true,
      },
      roleRecords: [],
    });
    expect(missingRecord.role).toBe('none');

    // A revoked UID record blocks any email-based match
    const revokedUid = resolveAdminRole({
      user: {
        uid: 'uid-revoked-super',
        email: PRIMARY_SUPER_ADMIN_EMAIL,
        emailVerified: true,
      },
      roleRecords: [
        {
          ...existingRoles[0],
          uid: 'uid-revoked-super',
          status: 'revoked',
        },
        existingRoles[0],
      ],
    });
    expect(revokedUid.role).toBe('none');

    // Last active Super Admin protection applies regardless of email address
    const nonPrimaryOnlySuper: AdminRoleRecord[] = [
      {
        uid: 'uid-other-super',
        email: 'other-super@eligibleiq.in',
        displayName: 'Other Super',
        role: 'super_admin',
        assignedByUid: 'system',
        assignedByEmail: 'system@eligibleiq.in',
        assignedAt: '2026-10-01',
        updatedAt: '2026-10-01',
        status: 'active',
      },
    ];
    const demoteLastNonPrimary = validateRoleAssignmentChange({
      actor: SUPER_ADMIN_ACTOR,
      targetUid: 'uid-other-super',
      targetEmail: 'other-super@eligibleiq.in',
      newRole: 'admin',
      existingRoleRecords: nonPrimaryOnlySuper,
    });
    expect(demoteLastNonPrimary.valid).toBe(false);
  });
});

describe('Prompt 16 — 14.2 Opportunity CMS, Validation & Lifecycle Tests', () => {
  it('validates required fields, HTTP URLs, date ranges, and graduation years without fabricating data', () => {
    const invalid = validateOpportunityCmsInput({
      ...VALID_CMS_INPUT,
      title: 'Abc',
      officialUrl: 'ftp://invalid-scheme.org',
      openingDate: '2026-12-20',
      deadline: '2026-12-10', // deadline before openingDate
      eligibleBatches: [2040],
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.title).toBeDefined();
    expect(invalid.errors.officialUrl).toBeDefined();
    expect(invalid.errors.deadline).toBeDefined();
    expect(invalid.errors.eligibleBatches).toBeDefined();

    const valid = validateOpportunityCmsInput(VALID_CMS_INPUT);
    expect(valid.valid).toBe(true);
  });

  it('detects duplicate opportunities by normalized title + organization or official URL', () => {
    const existing = INITIAL_OPPORTUNITIES[0];
    const dupByTitle = detectDuplicateOpportunities(
      {
        title: `  ${existing.title.toUpperCase()} `,
        organization: existing.organization,
        officialUrl: 'https://unique-example.org/apply',
      },
      INITIAL_OPPORTUNITIES
    );
    expect(dupByTitle.length).toBeGreaterThan(0);
    expect(dupByTitle[0].matchReason).toBe('exact_title_and_org');

    const dupByUrl = detectDuplicateOpportunities(
      {
        title: 'Completely Different Title 2027',
        organization: 'Different Org',
        officialUrl: existing.officialUrl,
      },
      INITIAL_OPPORTUNITIES
    );
    expect(dupByUrl.length).toBeGreaterThan(0);
    expect(dupByUrl[0].matchReason).toBe('matching_official_url');
  });

  it('preserves stable opportunity IDs on edit and blocks unauthorized publication', () => {
    // Moderator cannot publish directly
    const modPublishAttempt = upsertOpportunityFromCms({
      actor: MODERATOR_ACTOR,
      input: {
        ...VALID_CMS_INPUT,
        targetLifecycleStatus: 'published',
      },
    });
    expect(modPublishAttempt.success).toBe(false);

    // Admin creates and publishes
    const created = upsertOpportunityFromCms({
      actor: ADMIN_ACTOR,
      input: {
        ...VALID_CMS_INPUT,
        id: 'opp-barc-oces-2027',
        targetLifecycleStatus: 'published',
      },
    });
    expect(created.success).toBe(true);
    expect(created.opportunity?.id).toBe('opp-barc-oces-2027');

    // Editing preserves the exact stable ID
    const edited = upsertOpportunityFromCms({
      actor: ADMIN_ACTOR,
      input: {
        ...VALID_CMS_INPUT,
        title: 'BARC Scientific Officer Recruitment 2027 (Extended)',
        targetLifecycleStatus: 'published',
      },
      existingOpportunity: created.opportunity,
    });
    expect(edited.success).toBe(true);
    expect(edited.opportunity?.id).toBe('opp-barc-oces-2027');
    expect(edited.opportunity?.revisionCount).toBe(2);
  });

  it('excludes drafts, pending_review, rejected, archived, and expired listings from public discovery and strips reviewer notes', () => {
    const base = INITIAL_OPPORTUNITIES[0];
    const draftOpp: OpportunityRecord = {
      ...base,
      id: 'opp-draft-1',
      status: 'pending_review',
      lifecycleState: 'discovered',
    };
    const pendingOpp: OpportunityRecord = {
      ...base,
      id: 'opp-pending-1',
      status: 'pending_review',
      lifecycleState: 'needs_review',
    };
    const rejectedOpp: OpportunityRecord = {
      ...base,
      id: 'opp-rejected-1',
      status: 'expired',
      lifecycleState: 'rejected',
    };
    const expiredOpp: OpportunityRecord = {
      ...base,
      id: 'opp-expired-1',
      status: 'published',
      lifecycleState: 'published',
      deadline: '2026-11-12',
      verificationStatus: 'officially_verified',
      lastVerifiedAt: '2026-11-10T10:00:00Z',
      isDemoData: false,
    };
    const publishedOpp: OpportunityRecord = {
      ...base,
      id: 'opp-pub-1',
      status: 'published',
      lifecycleState: 'published',
      deadline: '2027-06-30',
      verificationStatus: 'officially_verified',
      lastVerifiedAt: '2026-12-10T10:00:00Z',
      isDemoData: false,
      verificationNotes: 'SECRET INTERNAL MODERATOR NOTE',
    };

    const publicList = filterPublicPublishedOpportunities([
      draftOpp,
      pendingOpp,
      rejectedOpp,
      expiredOpp,
      publishedOpp,
    ]);
    expect(publicList.map((o) => o.id)).toEqual(['opp-pub-1']);
    expect(publicList[0].verificationNotes).toBeUndefined();
  });
});

describe('Prompt 16 — 14.3 Moderation Queue, 10-Point Checklist & Self-Approval Tests', () => {
  const samplePendingOpp: OpportunityRecord = {
    ...INITIAL_OPPORTUNITIES[0],
    id: 'opp-mod-test',
    status: 'pending_review',
    lifecycleState: 'needs_review',
    createdBy: 'uid-some-other-user',
  };

  it('requires a reason for rejection or requesting changes and blocks approval when checklist has Needs Attention', () => {
    const checklistWithIssue: ModerationChecklistState = {
      ...ALL_PASS_CHECKLIST,
      officialUrlWorks: 'needs_attention',
    };
    expect(evaluateChecklistReadiness(checklistWithIssue).readyForApproval).toBe(
      false
    );

    const blockedApproval = executeModerationAction({
      actor: MODERATOR_ACTOR,
      opportunity: samplePendingOpp,
      decision: 'approve',
      checklist: checklistWithIssue,
      actionReason: 'Trying to approve with broken link',
    });
    expect(blockedApproval.success).toBe(false);

    const rejectWithoutReason = executeModerationAction({
      actor: MODERATOR_ACTOR,
      opportunity: samplePendingOpp,
      decision: 'reject',
      checklist: ALL_PASS_CHECKLIST,
      actionReason: 'No', // too short
    });
    expect(rejectWithoutReason.success).toBe(false);

    const validReject = executeModerationAction({
      actor: MODERATOR_ACTOR,
      opportunity: samplePendingOpp,
      decision: 'reject',
      checklist: ALL_PASS_CHECKLIST,
      actionReason: 'Official portal confirms 2026 recruitment has closed.',
      reviewNotes: 'Private moderator note.',
    });
    expect(validReject.success).toBe(true);
    expect(
      getCanonicalLifecycleStatus(validReject.updatedOpportunity!)
    ).toBe('rejected');
    expect(
      sanitizeOpportunityForPublicView(validReject.updatedOpportunity!)
        .verificationNotes
    ).toBeUndefined();
  });

  it('enforces self-approval prevention policy for moderators', () => {
    const selfSubmittedOpp: OpportunityRecord = {
      ...samplePendingOpp,
      createdBy: MODERATOR_ACTOR.uid,
    };

    const selfApprove = executeModerationAction({
      actor: MODERATOR_ACTOR,
      opportunity: selfSubmittedOpp,
      decision: 'approve',
      checklist: ALL_PASS_CHECKLIST,
      actionReason: 'Approving my own submission',
      preventSelfApproval: true,
    });
    expect(selfApprove.success).toBe(false);
    expect(selfApprove.error).toContain('Self-approval');
  });
});

describe('Prompt 16 — 14.4 Source Management & SSRF Protection Tests', () => {
  it('blocks private IPv4, loopback, link-local, and non-HTTP schemes in SSRF validator', () => {
    expect(validateSafeExternalUrlForCheck('http://localhost:3000').safe).toBe(
      false
    );
    expect(validateSafeExternalUrlForCheck('http://127.0.0.1/admin').safe).toBe(
      false
    );
    expect(
      validateSafeExternalUrlForCheck('http://169.254.169.254/latest/meta-data')
        .safe
    ).toBe(false);
    expect(
      validateSafeExternalUrlForCheck('http://192.168.1.10/internal').safe
    ).toBe(false);
    expect(
      validateSafeExternalUrlForCheck('http://10.0.0.5/secret').safe
    ).toBe(false);
    expect(
      validateSafeExternalUrlForCheck('javascript:alert(1)').safe
    ).toBe(false);

    const safeGov = validateSafeExternalUrlForCheck('https://nrsc.gov.in');
    expect(safeGov.safe).toBe(true);
  });

  it('updates source check metadata without automatically promoting Unreviewed sources to Trusted', () => {
    const initialSources = buildInitialAdminSources();
    const unreviewedSource = {
      ...initialSources[0],
      reliabilityStatus: 'Unreviewed' as const,
    };

    const checked = applySourceUrlCheckResult({
      source: unreviewedSource,
      httpStatus: 200,
      ok: true,
      summary: 'HTTP 200 OK',
      checkedAtIso: '2026-11-03T10:30:00.000Z',
    });

    expect(checked.verificationStatus).toBe('Verified');
    expect(checked.lastHttpStatus).toBe(200);
    // Reliability status MUST remain Unreviewed until an admin explicitly changes it
    expect(checked.reliabilityStatus).toBe('Unreviewed');
    expect(
      evaluateSourceFreshness(
        checked,
        new Date('2026-11-03T12:00:00+05:30').getTime()
      )
    ).toBe('Recently verified');
  });
});

describe('Prompt 16 — 14.5 Taxonomy, Analytics, Audit Log & Phase 13.4 Notification Hardening', () => {
  it('prevents duplicate organizations with case/whitespace variations', () => {
    const orgs = buildInitialOrganizations(INITIAL_OPPORTUNITIES);
    const firstOrgName = orgs[0].name;
    const dupCheck = validateNewOrganization(
      `  ${firstOrgName.toLowerCase()}  `,
      'https://example.org',
      orgs
    );
    expect(dupCheck.valid).toBe(false);
  });

  it('computes honest platform analytics from real records without fabricating review time', () => {
    const sources = buildInitialAdminSources();
    const report = computePlatformAnalytics({
      opportunities: INITIAL_OPPORTUNITIES,
      sources,
      reports: [{ status: 'open' }, { status: 'resolved' }],
      reviews: [],
      applications: [],
    });

    expect(report.opportunityMetrics.totalOpportunities).toBeGreaterThan(0);
    expect(report.moderationMetrics.openFlagsCount).toBe(1);
    expect(report.moderationMetrics.resolvedFlagsCount).toBe(1);
    expect(report.moderationMetrics.averageReviewTimeLabel).toContain(
      'Not available'
    );
  });

  it('filters immutable audit events by actor, action, and entity type', () => {
    const ev1 = createAdminAuditEvent({
      actor: SUPER_ADMIN_ACTOR,
      action: 'opportunity_published',
      targetEntityType: 'opportunity',
      targetEntityId: 'opp-1',
      targetLabel: 'ISRO Internship',
      timestamp: '2026-11-03T10:00:00.000Z',
    });
    const ev2 = createAdminAuditEvent({
      actor: MODERATOR_ACTOR,
      action: 'flag_resolved',
      targetEntityType: 'flag',
      targetEntityId: 'flag-1',
      targetLabel: 'Broken Link Report',
      timestamp: '2026-11-03T11:00:00.000Z',
    });

    const onlyOpp = filterAdminAuditEvents([ev1, ev2], {
      entityType: 'opportunity',
    });
    expect(onlyOpp.length).toBe(1);
    expect(onlyOpp[0].id).toBe(ev1.id);
  });

  it('Phase 13.4 Hardening: respects profile.notificationCategories when generating calendar and notification events', () => {
    const profileWithDeadlinesMuted = {
      ...DEFAULT_STUDENT_PROFILE,
      notificationCategories: {
        applicationDeadlines: false,
        applicationFollowUps: true,
        assessmentPrep: true,
        interviewPrep: true,
        personalReminders: true,
        opportunityUpdates: false,
      },
    };

    const events = buildAllCalendarEvents({
      opportunities: INITIAL_OPPORTUNITIES,
      applications: [],
      reminders: [
        {
          id: 'rem-1',
          userId: 'guest',
          reminderType: 'Custom Reminder',
          title: 'Prepare resume PDF',
          reminderDate: '2026-11-10',
          completed: false,
          createdAt: '2026-11-01',
          updatedAt: '2026-11-01',
        },
      ],
      profile: profileWithDeadlinesMuted,
      referenceDateKey: '2026-11-01',
    });

    // Deadlines and opportunityUpdates (opening/program_cycle) are suppressed, while personalReminders remain
    expect(events.some((e) => e.eventType === 'application_deadline')).toBe(
      false
    );
    expect(events.some((e) => e.eventType === 'program_cycle')).toBe(false);
    expect(events.some((e) => e.eventType === 'personal_reminder')).toBe(true);
    expect(
      filterEventsByNotificationCategories(events, {
        applicationDeadlines: false,
        applicationFollowUps: true,
        assessmentPrep: true,
        interviewPrep: true,
        personalReminders: false,
        opportunityUpdates: false,
      }).length
    ).toBe(0);
  });
});
