import { calculatePassportCompleteness } from '@/lib/passport/passport-engine';
import { describe, expect, test } from 'bun:test';
import {
  INITIAL_OPPORTUNITIES,
  DEFAULT_STUDENT_PROFILE,
  RECURRING_PROGRAMS,
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
} from '@/lib/opportunities-data';
import {
  selectClosingSoonOpportunities,
  selectPersonalizedRecommendations,
  selectNewlyDiscoveredOpportunities,
  selectPriorityActions,
  selectUpcomingTimelineItems,
  selectTrackerSummary,
  mergeCloudAndLocalProfile,
} from '@/lib/dashboard/dashboard-selectors';
import {
  DEFAULT_DISCOVERY_FILTERS,
  evaluateDiscoveryCatalog,
  applyDiscoveryFilters,
  removeSingleDiscoveryFilter,
  clearAllDiscoveryFilters,
  getActiveFilterChips,
  serializeDiscoveryStateToSearchParams,
  parseDiscoveryStateFromSearchParams,
} from '@/lib/discovery/filters';

describe('Prompt 12 — Student Dashboard & Opportunity Radar Selectors', () => {
  const referenceNow = new Date('2026-11-02T12:00:00Z');

  describe('1. Opportunities Closing Soon (selectClosingSoonOpportunities)', () => {
    test('includes future fixed deadlines sorted ascending and excludes expired, rolling, and unknown deadlines', () => {
      const customCatalog: OpportunityRecord[] = [
        {
          ...INITIAL_OPPORTUNITIES[0],
          id: 'opp-future-10d',
          title: 'Future 10 Days',
          deadline: '2026-11-12',
          deadlineType: 'Officially announced',
          status: 'published',
        },
        {
          ...INITIAL_OPPORTUNITIES[0],
          id: 'opp-future-3d',
          title: 'Future 3 Days',
          deadline: '2026-11-05',
          deadlineType: 'Officially announced',
          status: 'published',
        },
        {
          ...INITIAL_OPPORTUNITIES[0],
          id: 'opp-expired',
          title: 'Expired Opportunity',
          deadline: '2020-01-15',
          deadlineType: 'Officially announced',
          status: 'published',
        },
        {
          ...INITIAL_OPPORTUNITIES[0],
          id: 'opp-rolling',
          title: 'Rolling Opportunity',
          deadline: 'Rolling',
          deadlineType: 'Rolling',
          status: 'published',
        },
        {
          ...INITIAL_OPPORTUNITIES[0],
          id: 'opp-estimated',
          title: 'Estimated Cycle',
          deadline: '2026-11-04',
          deadlineType: 'Estimated from historical cycle',
          status: 'published',
        },
        {
          ...INITIAL_OPPORTUNITIES[0],
          id: 'opp-unknown',
          title: 'Unknown Deadline',
          deadline: '',
          deadlineType: 'Not announced',
          status: 'published',
        },
      ];

      const closingSoon = selectClosingSoonOpportunities({
        opportunities: customCatalog,
        profile: DEFAULT_STUDENT_PROFILE,
        applications: [],
        maxDaysWindow: 365,
        limit: 6,
        referenceDate: '2026-11-01',
      });

      expect(closingSoon.map((c) => c.opp.id)).toEqual([
        'opp-future-3d',
        'opp-future-10d',
      ]);
      expect(closingSoon[0].deadlineMetrics.daysRemaining).toBeLessThan(
        closingSoon[1].deadlineMetrics.daysRemaining
      );
    });
  });

  describe('2. Newly Discovered Opportunities (selectNewlyDiscoveredOpportunities)', () => {
    test('sorts by genuine discovery/verification timestamps when present', () => {
      const results = selectNewlyDiscoveredOpportunities({
        opportunities: INITIAL_OPPORTUNITIES,
        profile: DEFAULT_STUDENT_PROFILE,
        applications: [],
        limit: 4,
        referenceDate: '2026-11-01',
      });

      expect(results.hasReliableTimestamps).toBe(true);
      expect(results.sectionTitle).toBe('Newly discovered opportunities');
      expect(results.items.length).toBeGreaterThan(0);
      expect(results.items[0].verifiedTimestampMs).toBeGreaterThanOrEqual(
        results.items[results.items.length - 1].verifiedTimestampMs
      );
    });

    test('falls back neutrally to Explore opportunities when timestamps are absent', () => {
      const noTimestampCatalog: OpportunityRecord[] = [
        {
          ...INITIAL_OPPORTUNITIES[0],
          id: 'opp-no-ts-1',
          firstDiscoveredAt: undefined,
          lastVerifiedAt: undefined,
          lastChecked: '',
          deadline: '2027-11-20',
          status: 'published',
        },
      ];

      const results = selectNewlyDiscoveredOpportunities({
        opportunities: noTimestampCatalog,
        profile: DEFAULT_STUDENT_PROFILE,
        applications: [],
        limit: 4,
      });

      expect(results.hasReliableTimestamps).toBe(false);
      expect(results.sectionTitle).toBe('Explore opportunities');
      expect(results.items.length).toBe(1);
      expect(results.items[0].verifiedTimestampLabel).toBe(
        'Timestamp not listed'
      );
    });
  });

  describe('3. Personalized Recommendations & 4-State Eligibility Honesty', () => {
    test('separates interest relevance from eligibility state and never marks missing Passport fields as Potential mismatch', () => {
      const blankProfile: StudentProfile = {
        ...DEFAULT_STUDENT_PROFILE,
        degree: '',
        branch: '',
        graduationYear: 0,
        academicStage: '' as StudentProfile['academicStage'],
        skills: [],
        interests: [],
        opportunityTypesOfInterest: [],
        preferredWorkModes: [],
        preferredLocations: [],
        onboardingCompleted: false,
      };

      const recs = selectPersonalizedRecommendations({
        opportunities: INITIAL_OPPORTUNITIES,
        profile: blankProfile,
        applications: [],
        limit: 4,
        referenceDate: '2026-11-01',
      });

      expect(recs.hasSufficientProfileForPersonalization).toBe(false);
      expect(recs.personalizationStatusMessage).toContain(
        'Personalization is limited until your profile is complete'
      );
      expect(recs.items.length).toBeGreaterThan(0);

      for (const item of recs.items) {
        // Missing profile fields must NOT mark the student as 'Potential mismatch'
        expect(item.passportState).not.toBe('Potential mismatch');
        expect(['Not evaluated', 'More information needed']).toContain(
          item.passportState
        );
        expect(item.missingFieldPrompt?.sectionId).toBeDefined();
      }
    });

    test('produces truthful whyRecommended explanation bullets matching actual student profile attributes', () => {
      const csStudent: StudentProfile = {
        ...DEFAULT_STUDENT_PROFILE,
        degree: 'B.Tech / B.E.',
        branch: 'Computer Science',
        graduationYear: 2027,
        academicStage: 'Third Year',
        skills: ['Python', 'C++', 'Linux', 'Git'],
        opportunityTypesOfInterest: ['Open-source programs', 'Internships'],
        preferredWorkModes: ['Remote'],
        onboardingCompleted: true,
      };

      const recs = selectPersonalizedRecommendations({
        opportunities: INITIAL_OPPORTUNITIES,
        profile: csStudent,
        applications: [],
        limit: 6,
        referenceDate: '2026-11-01',
      });

      expect(recs.hasSufficientProfileForPersonalization).toBe(true);
      expect(recs.items.length).toBeGreaterThan(0);
      const topRec = recs.items[0];
      expect(topRec.whyRecommended.length).toBeGreaterThan(0);
      expect(topRec.interestRelevanceReasons.length).toBeGreaterThan(0);
    });
  });

  describe('4. Priority Actions, Timeline Distinction & Application Progress', () => {
    test('generates real priority actions for urgent saved deadlines and unapplied saved listings', () => {
      const savedApps: TrackedApplication[] = [
        {
          id: 'app-1',
          userId: 'u1',
          opportunityId: INITIAL_OPPORTUNITIES[0].id,
          opportunityTitle: INITIAL_OPPORTUNITIES[0].title,
          organization: INITIAL_OPPORTUNITIES[0].organization,
          category: INITIAL_OPPORTUNITIES[0].category,
          deadline: INITIAL_OPPORTUNITIES[0].deadline,
          officialUrl: INITIAL_OPPORTUNITIES[0].officialUrl,
          stage: 'Saved',
          notes: '',
          reminderDate: INITIAL_OPPORTUNITIES[0].deadline,
          updatedAt: '2026-11-01',
        },
      ];

      const actions = selectPriorityActions({
        opportunities: INITIAL_OPPORTUNITIES,
        profile: DEFAULT_STUDENT_PROFILE,
        applications: savedApps,
        maxActions: 4,
        referenceDate: '2026-11-01',
      });

      expect(actions.length).toBeGreaterThan(0);
      expect(
        actions.some(
          (a) =>
            a.type === 'urgent_tracked_deadline' ||
            a.type === 'saved_not_applied'
        )
      ).toBe(true);
    });

    test('distinguishes between application_deadline, personal_reminder, opportunity_start, and program_cycle in timeline', () => {
      const savedApps: TrackedApplication[] = [
        {
          id: 'app-1',
          userId: 'u1',
          opportunityId: INITIAL_OPPORTUNITIES[0].id,
          opportunityTitle: INITIAL_OPPORTUNITIES[0].title,
          organization: INITIAL_OPPORTUNITIES[0].organization,
          category: INITIAL_OPPORTUNITIES[0].category,
          deadline: '2027-06-15',
          officialUrl: INITIAL_OPPORTUNITIES[0].officialUrl,
          stage: 'Saved',
          notes: '',
          reminderDate: '2027-06-10',
          updatedAt: '2026-11-01',
        },
      ];

      const oppWithOpeningDate: OpportunityRecord = {
        ...INITIAL_OPPORTUNITIES[0],
        id: 'opp-opening-soon',
        title: 'Winter Fellowship 2027',
        openingDate: '2027-05-01',
        deadline: '2027-07-01',
        status: 'published',
      };

      const timeline = selectUpcomingTimelineItems({
        opportunities: [oppWithOpeningDate, ...INITIAL_OPPORTUNITIES],
        profile: {
          ...DEFAULT_STUDENT_PROFILE,
          followedPrograms: [RECURRING_PROGRAMS[0].id],
        },
        applications: savedApps,
        limit: 10,
        referenceDate: '2026-11-01',
      });

      const types = new Set(timeline.map((t) => t.itemType));
      expect(types.has('personal_reminder')).toBe(true);
      expect(types.has('opportunity_start')).toBe(true);
      expect(types.has('application_deadline')).toBe(true);
      expect(types.has('program_cycle')).toBe(true);
    });

    test('computes accurate Application Progress stage counts', () => {
      const apps: TrackedApplication[] = [
        {
          id: 'a1',
          userId: 'u1',
          opportunityId: 'o1',
          opportunityTitle: 'Opp 1',
          organization: 'Org 1',
          category: 'Internships',
          deadline: '2026-11-15',
          officialUrl: 'https://example.com/1',
          stage: 'Saved',
          notes: '',
          updatedAt: '2026-11-01',
        },
        {
          id: 'a2',
          userId: 'u1',
          opportunityId: 'o2',
          opportunityTitle: 'Opp 2',
          organization: 'Org 2',
          category: 'Fellowships',
          deadline: '2026-11-20',
          officialUrl: 'https://example.com/2',
          stage: 'Preparing',
          notes: '',
          updatedAt: '2026-11-02',
        },
        {
          id: 'a3',
          userId: 'u1',
          opportunityId: 'o3',
          opportunityTitle: 'Opp 3',
          organization: 'Org 3',
          category: 'Hackathons',
          deadline: '2026-11-25',
          officialUrl: 'https://example.com/3',
          stage: 'Selected',
          notes: '',
          updatedAt: '2026-11-02',
        },
      ];

      const summary = selectTrackerSummary(apps);
      expect(summary.totalTracked).toBe(3);
      expect(summary.savedCount).toBe(1);
      expect(summary.inProgressCount).toBe(1);
      expect(summary.submittedCount).toBe(0);
      expect(summary.completedCount).toBe(1);
    });
  });

  describe('5. Opportunity Radar Filtering, Saved Filter & Filter Composition', () => {
    const savedApp: TrackedApplication = {
      id: 'app-saved-1',
      userId: 'u1',
      opportunityId: INITIAL_OPPORTUNITIES[0].id,
      opportunityTitle: INITIAL_OPPORTUNITIES[0].title,
      organization: INITIAL_OPPORTUNITIES[0].organization,
      category: INITIAL_OPPORTUNITIES[0].category,
      deadline: INITIAL_OPPORTUNITIES[0].deadline,
      officialUrl: INITIAL_OPPORTUNITIES[0].officialUrl,
      stage: 'Saved',
      notes: '',
      updatedAt: '2026-11-01',
    };

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: DEFAULT_STUDENT_PROFILE,
      applications: [savedApp],
      query: '',
      personalizationEnabled: true,
      now: referenceNow,
    });

    test('filters by onlySaved and composes with category and workMode filters', () => {
      const savedOnlyFilters = {
        ...DEFAULT_DISCOVERY_FILTERS,
        onlySaved: true,
      };
      const savedResults = applyDiscoveryFilters(evaluated, savedOnlyFilters);
      expect(savedResults.length).toBe(1);
      expect(savedResults[0].opp.id).toBe(INITIAL_OPPORTUNITIES[0].id);

      // Active chip generated for onlySaved
      const chips = getActiveFilterChips(savedOnlyFilters);
      expect(chips.some((c) => c.key === 'onlySaved')).toBe(true);

      // URL round-trip for onlySaved
      const qs = serializeDiscoveryStateToSearchParams(
        savedOnlyFilters,
        'relevance'
      );
      expect(qs).toContain('saved=1');
      const parsed = parseDiscoveryStateFromSearchParams(qs);
      expect(parsed.filters.onlySaved).toBe(true);
    });

    test('clearing a single filter preserves other active filters, and clearing all restores the full catalog', () => {
      const combinedFilters = {
        ...DEFAULT_DISCOVERY_FILTERS,
        workMode: 'Remote' as const,
        onlySaved: true,
      };

      const afterRemovingSaved = removeSingleDiscoveryFilter(
        combinedFilters,
        'onlySaved'
      );
      expect(afterRemovingSaved.onlySaved).toBe(false);
      expect(afterRemovingSaved.workMode).toBe('Remote');

      const afterClearingAll = clearAllDiscoveryFilters(afterRemovingSaved);
      const fullResults = applyDiscoveryFilters(evaluated, afterClearingAll);
      const expectedTotal = INITIAL_OPPORTUNITIES.filter(
        (o) => o.status === 'published' && !o.isDemoData
      ).length;
      expect(fullResults.length).toBe(expectedTotal);
    });
  });

  describe('6. Cloud/Local Profile Persistence & Isolation (mergeCloudAndLocalProfile)', () => {
    test('preserves richer local Extended Passport fields when merging a 20-field Firestore snapshot for the same user', () => {
      const localExtendedProfile: StudentProfile = {
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'user-123',
        displayName: 'Aarav Sharma',
        academicScore: '8.9 CGPA',
        skillsToLearn: ['Rust', 'Kubernetes'],
        opportunityTypesOfInterest: ['Research internships', 'Fellowships'],
        preferredRoles: ['Systems Engineer', 'ML Researcher'],
      };

      // Simulate 20-field Firestore snapshot (which lacks extended fields)
      const cloudSnapshot: Partial<StudentProfile> = {
        uid: 'user-123',
        displayName: 'Aarav Sharma',
        email: 'aarav@iitb.ac.in',
        degree: 'B.Tech / B.E.',
        branch: 'Computer Science',
        graduationYear: 2027,
        skills: ['Python', 'C++', 'Rust'],
      };

      const merged = mergeCloudAndLocalProfile(
        cloudSnapshot,
        localExtendedProfile,
        'user-123'
      );

      expect(merged.uid).toBe('user-123');
      expect(merged.skills).toEqual(['Python', 'C++', 'Rust']);
      expect(merged.academicScore).toBe('8.9 CGPA');
      expect(merged.skillsToLearn).toEqual(['Rust', 'Kubernetes']);
      expect(merged.opportunityTypesOfInterest).toEqual([
        'Research internships',
        'Fellowships',
      ]);
      expect(merged.preferredRoles).toEqual([
        'Systems Engineer',
        'ML Researcher',
      ]);
    });

    test('never leaks another user local profile into a different authenticated user account', () => {
      const otherUserLocalProfile: StudentProfile = {
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'user-other-999',
        academicScore: '9.5 CGPA',
        preferredRoles: ['Quant Researcher'],
      };

      const cloudSnapshotUserA: Partial<StudentProfile> = {
        uid: 'user-A',
        displayName: 'Priya Nair',
        degree: 'M.Tech / M.E.',
        branch: 'AI & Data Science',
        graduationYear: 2026,
      };

      const merged = mergeCloudAndLocalProfile(
        cloudSnapshotUserA,
        otherUserLocalProfile,
        'user-A'
      );

      expect(merged.uid).toBe('user-A');
      expect(merged.displayName).toBe('Priya Nair');
      // Must NOT inherit user-other-999's academicScore or preferredRoles
      expect(merged.academicScore).toBe('');
      expect(merged.preferredRoles).not.toContain('Quant Researcher');
    });
  });
});

test('a complete Passport never gets a missing-detail action for unpublished batch rules', () => {
  const profile: StudentProfile = {
    ...DEFAULT_STUDENT_PROFILE, educationStatus: 'Undergraduate', areasOfInterest: ['Research'],
    preferredIndustries: ['Software'], preferredRoles: ['Developer'], preferredWorkModes: ['Remote'],
    preferredLocations: ['Delhi'], interests: ['Internships'], onboardingCompleted: true,
  };
  expect(calculatePassportCompleteness(profile).overallPercentage).toBe(100);
  const opp: OpportunityRecord = {
    ...INITIAL_OPPORTUNITIES[0], id: 'celonis-batch', organization: 'Celonis',
    eligibleBatches: [], unknownEligibilityFields: ['batches'], eligibleStages: [profile.academicStage],
    eligibleDegrees: [profile.degree], requiredExam: 'None', requiredSkills: [], deadline: '2027-05-01',
  };
  const params = {profile, opportunities: [opp], applications: [], referenceDate: '2027-01-01'};
  expect(selectPriorityActions(params).some(a => a.type === 'missing_passport_field')).toBe(false);
  expect(selectPersonalizedRecommendations(params).items.some(i => i.missingFieldPrompt)).toBe(false);
  const withMissingLocation = {...params, profile: {...profile, preferredLocations: []}};
  expect(selectPriorityActions(withMissingLocation).some(a => a.type === 'missing_passport_field')).toBe(false);
  const withMissingDegree = {...params, profile: {...profile, degree: ''}};
  expect(selectPriorityActions(withMissingDegree)).toContainEqual(expect.objectContaining({
    type: 'missing_passport_field', targetPassportSection: 'education',
  }));
});
