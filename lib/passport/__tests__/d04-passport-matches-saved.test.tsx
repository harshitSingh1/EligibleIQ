import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { EligibilityPassportWorkspace } from '@/components/EligibilityPassportWorkspace';
import MyMatchesWorkspace from '@/components/MyMatchesWorkspace';
import { SavedTrackerCalendarWorkspace } from '@/components/SavedTrackerCalendarWorkspace';
import {
  DEFAULT_STUDENT_PROFILE,
  RECURRING_PROGRAMS,
  type OpportunityRecord,
  type StudentProfile,
  type TrackedApplication,
} from '@/lib/opportunities-data';
import {
  normalizeStudentPassport,
  validatePassportSection,
} from '@/lib/passport/passport-engine';
import { syncExamPassportFields } from '@/lib/passport/exam-passport';
import { buildUnifiedOpportunityRecommendations } from '@/lib/passport/eligibility-recommendation-engine';
import {
  mergeCloudAndLocalApplications,
  unsaveOpportunityPreservingHistory,
} from '@/lib/tracker/tracker-calendar-engine';
import { mergeCloudAndLocalProfile } from '@/lib/dashboard/dashboard-selectors';

function makeVerifiedOpp(
  overrides: Partial<OpportunityRecord> & Pick<OpportunityRecord, 'id' | 'title'>
): OpportunityRecord {
  return {
    id: overrides.id,
    slug: overrides.slug || overrides.id,
    title: overrides.title,
    organization: overrides.organization || 'National Engineering Research Labs',
    category: overrides.category || 'Internship',
    classification: overrides.classification || 'Summer Research',
    summary: overrides.summary || 'Official verified student opportunity.',
    location: overrides.location || 'Bengaluru',
    workMode: overrides.workMode || 'Hybrid',
    compensation: overrides.compensation || '₹45,000 / month',
    compensationType: overrides.compensationType || 'Stipend',
    deadline: overrides.deadline || '2027-05-20',
    deadlineType: overrides.deadlineType || 'Officially announced',
    eligibleDegrees: overrides.eligibleDegrees || ['B.Tech', 'B.E.'],
    eligibleBatches: overrides.eligibleBatches || [2027],
    eligibleStages: overrides.eligibleStages || ['Third Year', 'Final Year'],
    minExperienceMonths: overrides.minExperienceMonths ?? 0,
    maxExperienceMonths: overrides.maxExperienceMonths ?? 12,
    requiredSkills: overrides.requiredSkills || ['Python'],
    preferredSkills: overrides.preferredSkills || ['SQL'],
    requiredExam: overrides.requiredExam,
    minCgpa: overrides.minCgpa,
    officialUrl: overrides.officialUrl || 'https://example.org/official',
    applicationUrl: overrides.applicationUrl || 'https://example.org/apply',
    sourceType: overrides.sourceType || 'Official source',
    sourceName: overrides.sourceName || 'Official Portal',
    lastChecked: overrides.lastChecked || '2026-12-01',
    lastVerifiedAt: overrides.lastVerifiedAt || '2026-12-01T00:00:00.000Z',
    verificationStatus: overrides.verificationStatus || 'officially_verified',
    status: overrides.status || 'published',
    isDemoData: overrides.isDemoData ?? false,
    ...overrides,
  } as OpportunityRecord;
}

const BASE_PROFILE: StudentProfile = normalizeStudentPassport({
  ...DEFAULT_STUDENT_PROFILE,
  uid: 'student-a',
  fullName: 'Aarav Sharma',
  degree: 'B.Tech',
  branch: 'Computer Science & Engineering',
  graduationYear: 2027,
  stage: 'Third Year',
  skills: ['Python', 'TypeScript', 'SQL'],
  interests: ['Software Engineering', 'Open Source'],
  opportunityTypesOfInterest: ['Internship', 'Fellowship'],
  preferredWorkModes: ['Remote', 'Hybrid'],
  followedPrograms: [RECURRING_PROGRAMS[0].id, RECURRING_PROGRAMS[1].id],
  academicScore: undefined,
  cgpa: undefined,
  qualifiedExams: ['GATE', 'TCS iON NQT'],
  examQualifications: [
    {
      exam: 'GATE',
      paper: 'CS',
      score: '735 / 1000',
      year: '2026',
      validity: 'Valid 3 years',
    },
    {
      exam: 'TCS iON NQT',
      paper: 'Cognitive + IT',
      score: '84%',
      year: '2026',
    },
  ],
});

const NOOP = () => {};

describe('D04.04 Eligibility Passport — Wallet, Direct Editing & Exam Scorecards', () => {
  test('renders Qualification Wallet with integrated completeness bar, progressive breakdown, and self-reported disclaimer', () => {
    const verifiedOpp = makeVerifiedOpp({
      id: 'opp-python-intern',
      title: 'Backend Engineering Summer Internship',
    });

    const html = renderToStaticMarkup(
      React.createElement(EligibilityPassportWorkspace, {
        profile: BASE_PROFILE,
        opportunities: [verifiedOpp],
        isAuthenticated: true,
        onSaveProfile: NOOP,
        onExploreOpportunities: NOOP,
      })
    );

    expect(html).toContain('data-testid="qualification-wallet"');
    expect(html).toContain('data-testid="passport-completion-percentage"');
    expect(html).toContain('data-testid="passport-eligibility-breakdown"');
    expect(html).toContain('Self-reported qualifications. Not an independently verified credential.');
    expect(html).toContain('B.Tech');
    expect(html).toContain('2 exams');
    expect(html).toContain('Explore matches');
  });

  test('renders Exam Passport scorecards with TCS iON NQT separation and validates section edits', () => {
    const synced = syncExamPassportFields({
      qualifiedExams: ['GATE', 'TCS iON NQT'],
      examQualifications: BASE_PROFILE.examQualifications,
    });
    expect(synced.qualifiedExams).toContain('GATE');
    expect(synced.qualifiedExams).toContain('TCS iON NQT');
    expect(synced.qualifiedExams).not.toContain('TCS NQT');

    const html = renderToStaticMarkup(
      React.createElement(EligibilityPassportWorkspace, {
        profile: BASE_PROFILE,
        opportunities: [],
        isAuthenticated: true,
        initialFocusedSection: 'skills',
        onSaveProfile: NOOP,
        onExploreOpportunities: NOOP,
      })
    );

    expect(html).toContain('data-testid="passport-section-skills"');
    expect(html).toContain('Self-reported only');
    expect(html).toContain('never equated with direct TCS company recruitment');
    expect(html).toContain('735 / 1000');

    const invalidEducation = validatePassportSection('education', {
      ...BASE_PROFILE,
      degree: '',
      graduationYear: 0,
    });
    expect(invalidEducation.valid).toBe(false);
    expect(Object.keys(invalidEducation.errors).length).toBeGreaterThan(0);

    const validEducation = validatePassportSection('education', BASE_PROFILE);
    expect(validEducation.valid).toBe(true);
  });
});

describe('D04.05 My Matches — Recommendation Groups, Missing Info, Hidden Records & Truthful States', () => {
  const eligibleOpp = makeVerifiedOpp({
    id: 'opp-eligible-match',
    title: 'Software Engineering Intern (Python)',
    category: 'Internship',
    requiredSkills: ['Python'],
    eligibleDegrees: ['B.Tech', 'B.E.'],
    eligibleBatches: [2027],
  });

  const missingCgpaOpp = makeVerifiedOpp({
    id: 'opp-needs-cgpa',
    title: 'National Merit Research Fellowship',
    category: 'Fellowship',
    minCgpa: 8.0,
    eligibleDegrees: ['B.Tech', 'B.E.'],
    eligibleBatches: [2027],
    requiredSkills: ['Python'],
  });

  const mismatchBatchOpp = makeVerifiedOpp({
    id: 'opp-batch-mismatch',
    title: '2025 Graduate Systems Engineer',
    category: 'Full-Time',
    eligibleDegrees: ['MBA'],
    eligibleBatches: [2025],
    eligibleStages: ['Recent Graduate'],
  });

  const syntheticDraftOpps: OpportunityRecord[] = [
    makeVerifiedOpp({
      id: 'opp-synthetic-demo',
      title: 'Demo Synthetic Listing Must Never Appear',
      isDemoData: true,
    }),
    makeVerifiedOpp({
      id: 'opp-unpublished-draft',
      title: 'Unpublished Draft Listing Must Never Appear',
      status: 'draft',
    }),
  ];

  test('groups verified opportunities accurately, never guesses missing CGPA, and strips synthetic/draft listings', () => {
    const rec = buildUnifiedOpportunityRecommendations({
      opportunities: [eligibleOpp, missingCgpaOpp, mismatchBatchOpp],
      profile: BASE_PROFILE,
      applications: [],
      hiddenOpportunityIds: [],
    });

    const eligibleIds = [
      ...rec.groups.eligibleAndRelevant,
      ...rec.groups.eligibleLowerRelevance,
    ].map((item) => item.opp.id);
    const needsInfoIds = rec.groups.moreInformationNeeded.map((item) => item.opp.id);
    const mismatchIds = rec.groups.potentialMismatch.map((item) => item.opp.id);

    expect(eligibleIds).toContain('opp-eligible-match');
    // Missing CGPA must be classified as needs info — never eligible or mismatch
    expect(needsInfoIds).toContain('opp-needs-cgpa');
    expect(eligibleIds).not.toContain('opp-needs-cgpa');
    expect(mismatchIds).not.toContain('opp-needs-cgpa');
    expect(mismatchIds).toContain('opp-batch-mismatch');

    const populatedHtml = renderToStaticMarkup(
      React.createElement(MyMatchesWorkspace, {
        opportunities: [
          eligibleOpp,
          missingCgpaOpp,
          mismatchBatchOpp,
          ...syntheticDraftOpps,
        ],
        profile: BASE_PROFILE,
        applications: [],
        loading: false,
        error: null,
        onInspect: NOOP,
        onPassport: NOOP,
        onDiscover: NOOP,
        onBookmark: NOOP,
        onUnsave: NOOP,
        onHideOpportunity: NOOP,
        onRestoreHiddenOpportunities: NOOP,
      })
    );

    expect(populatedHtml).toContain('data-testid="my-matches-workspace"');
    expect(populatedHtml).toContain('Software Engineering Intern (Python)');
    expect(populatedHtml).toContain('Matches recorded requirements');
    expect(populatedHtml).not.toContain('Demo Synthetic Listing Must Never Appear');
    expect(populatedHtml).not.toContain('Unpublished Draft Listing Must Never Appear');
  });

  test('excludes hiddenOpportunityIds from active groups and renders Restore all control', () => {
    const profileWithHidden: StudentProfile = {
      ...BASE_PROFILE,
      hiddenOpportunityIds: ['opp-eligible-match'],
    };

    const html = renderToStaticMarkup(
      React.createElement(MyMatchesWorkspace, {
        opportunities: [eligibleOpp, missingCgpaOpp],
        profile: profileWithHidden,
        applications: [],
        loading: false,
        error: null,
        onInspect: NOOP,
        onPassport: NOOP,
        onDiscover: NOOP,
        onBookmark: NOOP,
        onUnsave: NOOP,
        onHideOpportunity: NOOP,
        onRestoreHiddenOpportunities: NOOP,
      })
    );

    expect(html).toContain('data-testid="my-matches-hidden-count"');
    expect(html).toContain('1 hidden opportunity');
    expect(html).toContain('Restore all');
    expect(html).not.toContain('data-testid="match-card-opp-eligible-match"');
  });

  test('renders truthful loading, unavailable catalogue, and empty states', () => {
    const loadingHtml = renderToStaticMarkup(
      React.createElement(MyMatchesWorkspace, {
        opportunities: [],
        profile: BASE_PROFILE,
        applications: [],
        loading: true,
        error: null,
        onInspect: NOOP,
        onPassport: NOOP,
        onDiscover: NOOP,
        onBookmark: NOOP,
        onUnsave: NOOP,
      })
    );
    expect(loadingHtml).toContain('data-testid="my-matches-loading"');
    expect(loadingHtml).toContain('Synthetic records are never displayed');

    const errorHtml = renderToStaticMarkup(
      React.createElement(MyMatchesWorkspace, {
        opportunities: [],
        profile: BASE_PROFILE,
        applications: [],
        loading: false,
        error: 'Live catalogue connection timed out.',
        onInspect: NOOP,
        onPassport: NOOP,
        onDiscover: NOOP,
        onBookmark: NOOP,
        onUnsave: NOOP,
      })
    );
    expect(errorHtml).toContain('data-testid="my-matches-error"');
    expect(errorHtml).toContain('Catalogue temporarily unavailable');
    expect(errorHtml).toContain('/programs');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(MyMatchesWorkspace, {
        opportunities: [],
        profile: BASE_PROFILE,
        applications: [],
        loading: false,
        error: null,
        onInspect: NOOP,
        onPassport: NOOP,
        onDiscover: NOOP,
        onBookmark: NOOP,
        onUnsave: NOOP,
      })
    );
    expect(emptyHtml).toContain('data-testid="my-matches-empty"');
    expect(emptyHtml).toContain('No verified open opportunities right now');
    expect(emptyHtml).toContain('/programs');
    expect(emptyHtml).toContain('/career-pathways');
  });
});

describe('D04.06 Saved Opportunities — Stage Preservation & Followed Recurring Programs', () => {
  test('unsaveOpportunityPreservingHistory removes Saved-only bookmarks while preserving Applied/Interview history', () => {
    const simpleSaved: TrackedApplication = {
      id: 'app-saved-only',
      opportunityId: 'opp-saved-only',
      userId: 'student-a',
      stage: 'Saved',
      isSavedBookmark: true,
      savedAt: '2026-12-01T10:00:00.000Z',
      notes: '',
      updatedAt: '2026-12-01T10:00:00.000Z',
      history: [{ stage: 'Saved', timestamp: '2026-12-01T10:00:00.000Z' }],
    };

    const appliedRecord: TrackedApplication = {
      id: 'app-applied-active',
      opportunityId: 'opp-applied-active',
      userId: 'student-a',
      stage: 'Interview',
      isSavedBookmark: true,
      savedAt: '2026-11-20T10:00:00.000Z',
      appliedAt: '2026-11-25T12:00:00.000Z',
      notes: 'Completed coding round; technical interview next Tuesday.',
      updatedAt: '2026-12-02T10:00:00.000Z',
      history: [
        { stage: 'Saved', timestamp: '2026-11-20T10:00:00.000Z' },
        { stage: 'Applied', timestamp: '2026-11-25T12:00:00.000Z' },
        { stage: 'Interview', timestamp: '2026-12-02T10:00:00.000Z' },
      ],
    };

    const removedRes = unsaveOpportunityPreservingHistory(
      [simpleSaved, appliedRecord],
      'opp-saved-only'
    );
    expect(removedRes.action).toBe('removed');
    expect(removedRes.applications.map((a) => a.opportunityId)).toEqual([
      'opp-applied-active',
    ]);

    const preservedRes = unsaveOpportunityPreservingHistory(
      [simpleSaved, appliedRecord],
      'opp-applied-active'
    );
    expect(preservedRes.action).toBe('unbookmarked_kept_history');
    const kept = preservedRes.applications.find(
      (a) => a.opportunityId === 'opp-applied-active'
    );
    expect(kept).toBeDefined();
    expect(kept?.isSavedBookmark).toBe(false);
    expect(kept?.stage).toBe('Interview');
    expect(kept?.appliedAt).toBe('2026-11-25T12:00:00.000Z');
    expect(kept?.history?.length).toBe(3);
  });

  test('SavedTrackerCalendarWorkspace renders unified Saved heading, followed programs shelf, and recurring program toggle controls', () => {
    const savedOpp = makeVerifiedOpp({
      id: 'opp-saved-bookmark',
      title: 'Open Source Mentorship Fellowship',
      category: 'Fellowship',
    });

    const savedApp: TrackedApplication = {
      id: 'app-1',
      opportunityId: savedOpp.id,
      userId: 'student-a',
      stage: 'Saved',
      isSavedBookmark: true,
      savedAt: '2026-12-01T08:00:00.000Z',
      notes: '',
      updatedAt: '2026-12-01T08:00:00.000Z',
      history: [{ stage: 'Saved', timestamp: '2026-12-01T08:00:00.000Z' }],
    };

    const html = renderToStaticMarkup(
      React.createElement(SavedTrackerCalendarWorkspace, {
        opportunities: [savedOpp],
        profile: BASE_PROFILE,
        applications: [savedApp],
        reminders: [],
        isAuthenticated: true,
        activeSubTab: 'saved',
        onChangeSubTab: NOOP,
        onInspectOpportunity: NOOP,
        onExploreRadar: NOOP,
        onOpenSignIn: NOOP,
        onUpdateApplication: NOOP,
        onUnsaveFromSavedList: NOOP,
        onDeleteApplicationRecord: NOOP,
        onSaveReminder: () => ({ valid: true, errors: {} }),
        onToggleReminderComplete: NOOP,
        onDeleteReminder: NOOP,
        onToggleFollowProgram: NOOP,
        onUpdateDigestPreferences: NOOP,
        browserNotificationsEnabled: false,
        browserNotificationPermission: 'default',
        onRequestBrowserNotifications: NOOP,
        onDisableBrowserNotifications: NOOP,
      })
    );

    expect(html).toContain('Tracker');
    expect(html).toContain('journey-subtab-collections');
    expect(html).toContain('data-testid="followed-programs-shelf"');
    expect(html).toContain(RECURRING_PROGRAMS[0].name);
    expect(html).toContain('Check official announcements for confirmed dates.');
    expect(html).toContain(`data-testid="toggle-follow-program-${RECURRING_PROGRAMS[0].id}"`);
    expect(html).toContain('Open Source Mentorship Fellowship');
  });
});

describe('D04.04–D04.06 Account Switching Isolation & Authenticated Navigation', () => {
  test('switching accounts never leaks User A Passport, followed programs, hidden opportunities, or bookmarks into User B', () => {
    const userALocalProfile: StudentProfile = {
      ...BASE_PROFILE,
      uid: 'uid-user-a',
      fullName: 'User A Private Name',
      followedPrograms: ['gsoc', 'sih'],
      hiddenOpportunityIds: ['opp-secret-a'],
      skills: ['Rust', 'CUDA'],
    };

    const userBCloudProfile: Partial<StudentProfile> = {
      uid: 'uid-user-b',
      fullName: 'User B Account',
      degree: 'B.Sc',
      graduationYear: 2028,
      skills: ['Java'],
      followedPrograms: [],
      hiddenOpportunityIds: [],
    };

    const mergedB = mergeCloudAndLocalProfile(
      userBCloudProfile,
      userALocalProfile,
      'uid-user-b'
    );

    expect(mergedB.uid).toBe('uid-user-b');
    expect(mergedB.fullName).toBe('User B Account');
    expect(mergedB.skills).toEqual(['Java']);
    expect(mergedB.followedPrograms || []).not.toContain('gsoc');
    expect(mergedB.hiddenOpportunityIds || []).not.toContain('opp-secret-a');

    const userALocalApps: TrackedApplication[] = [
      {
        id: 'app-a-1',
        opportunityId: 'opp-private-a',
        userId: 'uid-user-a',
        stage: 'Applied',
        isSavedBookmark: true,
        notes: 'User A private notes',
        updatedAt: '2026-12-05T10:00:00.000Z',
      },
    ];

    const mergedAppsB = mergeCloudAndLocalApplications([], userALocalApps, 'uid-user-b');
    expect(mergedAppsB).toHaveLength(0);
  });

  test('authenticated navigation exposes Matches on desktop and mobile drawer', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'components', 'OpportunityRadarApp.tsx'),
      'utf8'
    );
    const nav = fs.readFileSync(path.join(process.cwd(),'components/SiteNavigation.tsx'),'utf8');
    expect(nav).not.toContain("['Matches','/?tab=matches']");
    expect(nav.match(/links\(primary\)/g)).toHaveLength(2);
    expect(source).toContain('handleHideOpportunity');
    expect(source).toContain('handleRestoreHiddenOpportunities');
  });
});
