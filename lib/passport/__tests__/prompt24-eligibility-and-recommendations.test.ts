import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_STUDENT_PROFILE,
  INITIAL_OPPORTUNITIES,
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  evaluateEligibility,
} from '@/lib/opportunities-data';
import {
  buildUnifiedOpportunityRecommendations,
  clearEligibilityEvaluationCache,
  computeOpportunityEligibilityVersion,
  computeStudentProfileEligibilityVersion,
  doesStudentBranchMatchRequirement,
  doesStudentDegreeMatchRequirement,
  evaluateHardOpportunityEligibility,
  evaluateOpportunityRelevanceAndExplanation,
  getEligibilityEvaluationCacheStats,
} from '@/lib/passport/eligibility-recommendation-engine';
import {
  mergeCloudAndLocalProfile,
  selectPersonalizedRecommendations,
} from '@/lib/dashboard/dashboard-selectors';
import { buildComprehensiveEligibilityBreakdown } from '@/lib/detail/detail-engine';
import {
  applyAllSqlMigrations,
  closeIsolatedPostgresInstance,
  createIsolatedPostgresInstance,
  executeWithRLSContext,
  StudentEligibilityEvaluationsRepository,
} from '@/lib/database';

function makeSyntheticOpportunity(
  overrides: Partial<OpportunityRecord> = {}
): OpportunityRecord {
  return {
    id: 'opp-synth-cs-2027',
    title: 'Software Systems Engineering Internship 2027',
    organization: 'Acme Cloud Systems',
    category: 'Internships',
    classification: 'Internship',
    summary:
      'Backend distributed systems and TypeScript cloud engineering internship for 2027 batch B.Tech CS/IT students.',
    location: 'Bengaluru, Karnataka',
    workMode: 'Hybrid',
    compensation: 'INR 60,000 / month',
    compensationType: 'Stipend',
    deadline: '2026-11-18',
    deadlineType: 'Officially announced',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech in Computer Science or IT'],
    eligibleBranches: ['Computer Science', 'Information Technology'],
    eligibleBatches: [2027],
    maxExperienceMonths: 6,
    requiredSkills: ['TypeScript', 'Python', 'SQL'],
    requiredExam: 'None',
    officialUrl: 'https://acme.example.com/careers/intern-2027',
    sourceType: 'Official source',
    sourceName: 'Acme Careers Portal',
    lastChecked: '2026-11-01 10:00 IST',
    status: 'published',
    createdBy: 'system',
    minCgpa: 7.0,
    ...overrides,
  };
}

function makeSyntheticStudent(
  overrides: Partial<StudentProfile> = {}
): StudentProfile {
  return {
    ...DEFAULT_STUDENT_PROFILE,
    uid: 'student-prompt24-1',
    degree: 'B.Tech Computer Science',
    branch: 'Computer Science & Engineering',
    academicStage: 'Third Year',
    graduationYear: 2027,
    academicScore: '8.2',
    academicScoreType: 'CGPA (10-point)',
    experienceMonths: 0,
    skills: ['TypeScript', 'Python', 'React', 'SQL'],
    interests: ['Internships', 'Open source'],
    preferredRoles: ['Software Engineering Intern'],
    preferredLocations: ['Bengaluru', 'Remote'],
    preferredWorkModes: ['Hybrid', 'Remote'],
    onboardingCompleted: true,
    ...overrides,
  };
}

describe('Prompt 24 — Eligibility Matching & Explainable Recommendation Engine', () => {
  it('1. Evaluates all 4 canonical eligibility outcomes: eligible, potential_mismatch, more_information_needed, and not_evaluated', () => {
    const opp = makeSyntheticOpportunity();
    const student = makeSyntheticStudent();

    // 1A. Eligible: B.Tech Computer Science, 2027 batch, CGPA 8.2 >= 7.0
    const eligibleRes = evaluateHardOpportunityEligibility(opp, student, {
      bypassCache: true,
    });
    expect(eligibleRes.outcome).toBe('eligible');
    expect(eligibleRes.passportState).toBe('Likely eligible');
    expect(eligibleRes.mandatoryFailedCount).toBe(0);
    expect(eligibleRes.mandatoryUnknownCount).toBe(0);
    expect(eligibleRes.mandatoryPassedCount).toBeGreaterThanOrEqual(4);

    // 1B. More information needed: If CGPA is missing on an opportunity with minCgpa: 7.0, outcome MUST be more_information_needed, NOT potential_mismatch
    const missingCgpaStudent = makeSyntheticStudent({
      academicScore: '',
      academicScoreType: 'Not provided',
    });
    const moreInfoRes = evaluateHardOpportunityEligibility(
      opp,
      missingCgpaStudent,
      { bypassCache: true }
    );
    expect(moreInfoRes.outcome).toBe('more_information_needed');
    expect(moreInfoRes.passportState).toBe('More information needed');
    expect(moreInfoRes.mandatoryFailedCount).toBe(0);
    expect(
      moreInfoRes.missingInformation.some((m) => m.fieldKey === 'academicScore')
    ).toBe(true);

    // 1C. Potential mismatch: Confirmed mandatory requirement fails (e.g., graduation year 2028 when 2027 is required)
    const mismatchStudent = makeSyntheticStudent({ graduationYear: 2028 });
    const mismatchRes = evaluateHardOpportunityEligibility(opp, mismatchStudent, {
      bypassCache: true,
    });
    expect(mismatchRes.outcome).toBe('potential_mismatch');
    expect(mismatchRes.passportState).toBe('Potential mismatch');
    expect(mismatchRes.mandatoryFailedCount).toBe(1);
    expect(mismatchRes.failedMandatoryRequirements[0].fieldKey).toBe(
      'graduationYear'
    );

    // 1D. Not evaluated: Insufficient data on student profile or opportunity has no structured requirements
    const emptyPassportStudent = makeSyntheticStudent({
      degree: '',
      branch: '',
      graduationYear: 0,
      academicStage: '' as unknown as StudentProfile['academicStage'],
    });
    const notEvaluatedRes = evaluateHardOpportunityEligibility(
      opp,
      emptyPassportStudent,
      { bypassCache: true }
    );
    expect(notEvaluatedRes.outcome).toBe('not_evaluated');
    expect(notEvaluatedRes.passportState).toBe('Not evaluated');
  });

  it('2. Distinguishes mandatory vs. preferred requirements and never fails eligibility on preferred bonus skills', () => {
    const oppWithPreferred = makeSyntheticOpportunity({
      requiredSkills: ['TypeScript'],
      preferredSkills: ['Kubernetes', 'GraphQL'],
      skillsAreMandatory: true,
    });
    const student = makeSyntheticStudent({
      skills: ['TypeScript'], // Has mandatory skill, lacks preferred bonus skills
    });

    const res = evaluateHardOpportunityEligibility(oppWithPreferred, student, {
      bypassCache: true,
    });
    expect(res.outcome).toBe('eligible');

    const prefEval = res.requirementEvaluations.find(
      (e) => e.id === 'req-preferred-skills'
    );
    expect(prefEval).toBeDefined();
    expect(prefEval?.importance).toBe('preferred');
    expect(prefEval?.result).toBe('Not Applicable');
  });

  it('3. Evaluates composite AND / OR eligibility rules accurately', () => {
    const oppWithCompositeOr = makeSyntheticOpportunity({
      compositeEligibilityRules: [
        {
          id: 'rule-gate-or-cgpa',
          operator: 'OR',
          importance: 'mandatory',
          description: 'Must hold valid GATE qualification OR have CGPA >= 8.0',
          conditions: [
            { field: 'exam', allowedValues: ['GATE'] },
            { field: 'minCgpa', minValue: 8.0 },
          ],
        },
      ],
    });

    // Student has no GATE exam, but has 8.2 CGPA -> OR condition passes!
    const studentPassOr = makeSyntheticStudent({
      qualifiedExams: [],
      academicScore: '8.2',
    });
    const resPassOr = evaluateHardOpportunityEligibility(
      oppWithCompositeOr,
      studentPassOr,
      { bypassCache: true }
    );
    expect(resPassOr.outcome).toBe('eligible');

    // Composite AND rule where one condition fails -> potential_mismatch
    const oppWithCompositeAnd = makeSyntheticOpportunity({
      compositeEligibilityRules: [
        {
          id: 'rule-and-strict',
          operator: 'AND',
          importance: 'mandatory',
          description: 'Requires both 2027 batch AND Rust skill',
          conditions: [
            { field: 'graduationYear', allowedValues: [2027] },
            { field: 'skill', allowedValues: ['Rust'] },
          ],
        },
      ],
    });
    const resFailAnd = evaluateHardOpportunityEligibility(
      oppWithCompositeAnd,
      studentPassOr,
      { bypassCache: true }
    );
    expect(resFailAnd.outcome).toBe('potential_mismatch');
  });

  it('4. Matches degree and branch synonyms deterministically without inferring unrelated qualifications', () => {
    expect(
      doesStudentDegreeMatchRequirement('B.Tech Computer Science', [
        'B.Tech / B.E.',
        'B.Tech in Computer Science or IT',
      ])
    ).toBe(true);
    expect(
      doesStudentDegreeMatchRequirement('B.Tech Computer Science', [
        'PhD / Doctoral',
        'M.Tech / MCA',
      ])
    ).toBe(false);

    expect(
      doesStudentBranchMatchRequirement('Computer Science & Engineering', [
        'Computer Science',
        'IT',
      ])
    ).toBe(true);
    expect(
      doesStudentBranchMatchRequirement('Mechanical Engineering', [
        'Computer Science',
        'Information Technology',
      ])
    ).toBe(false);
  });

  it('5. Supports graduation-year ranges as well as explicit batch lists', () => {
    const oppRange = makeSyntheticOpportunity({
      eligibleBatches: [],
      graduationYearRange: { minYear: 2026, maxYear: 2028 },
    });

    const student2027 = makeSyntheticStudent({ graduationYear: 2027 });
    const student2030 = makeSyntheticStudent({ graduationYear: 2030 });

    expect(
      evaluateHardOpportunityEligibility(oppRange, student2027, {
        bypassCache: true,
      }).outcome
    ).toBe('eligible');
    expect(
      evaluateHardOpportunityEligibility(oppRange, student2030, {
        bypassCache: true,
      }).outcome
    ).toBe('potential_mismatch');
  });

  it('6. Enforces strict CGPA vs. Percentage rules: never converts scales without an explicit scoreConversionRule, and never penalizes missing CGPA when opportunity has no score cutoff', () => {
    // Case A: Opportunity has NO CGPA requirement; student has missing CGPA -> MUST be eligible!
    const oppNoScoreCutoff = makeSyntheticOpportunity({
      minCgpa: undefined,
      minPercentage: undefined,
    });
    const studentNoCgpa = makeSyntheticStudent({
      academicScore: '',
      academicScoreType: 'Not provided',
    });
    const resNoCutoff = evaluateHardOpportunityEligibility(
      oppNoScoreCutoff,
      studentNoCgpa,
      { bypassCache: true }
    );
    expect(resNoCutoff.outcome).toBe('eligible');
    const scoreNaRow = resNoCutoff.requirementEvaluations.find(
      (r) => r.id === 'req-score-na'
    );
    expect(scoreNaRow?.result).toBe('Not Applicable');

    // Case B: Opportunity requires minCgpa: 7.5 (no minPercentage and no scoreConversionRule), student provides 78% -> MUST be Unknown (more_information_needed), NOT silently converted!
    const oppCgpaOnly = makeSyntheticOpportunity({
      minCgpa: 7.5,
      minPercentage: undefined,
      scoreConversionRule: undefined,
    });
    const studentPercentageOnly = makeSyntheticStudent({
      academicScore: '78%',
      academicScoreType: 'Percentage (%)',
    });
    const resNoSilentConvert = evaluateHardOpportunityEligibility(
      oppCgpaOnly,
      studentPercentageOnly,
      { bypassCache: true }
    );
    expect(resNoSilentConvert.outcome).toBe('more_information_needed');
    const scoreEval = resNoSilentConvert.requirementEvaluations.find(
      (r) => r.id === 'req-score'
    );
    expect(scoreEval?.result).toBe('Unknown');
    expect(scoreEval?.explanation).toContain(
      'no official CGPA-to-percentage conversion formula is stated'
    );

    // Case C: Opportunity provides a documented scoreConversionRule (×9.5 CBSE/AICTE rule) -> deterministic comparison succeeds
    const oppWithDocumentedRule = makeSyntheticOpportunity({
      minCgpa: 7.5,
      minPercentage: undefined,
      scoreConversionRule: {
        cgpaToPercentageMultiplier: 9.5,
        ruleSource: 'AICTE Standard Scale',
      },
    });
    const resDocumentedConvert = evaluateHardOpportunityEligibility(
      oppWithDocumentedRule,
      studentPercentageOnly,
      { bypassCache: true }
    );
    expect(resDocumentedConvert.outcome).toBe('eligible');
  });

  it('7. Evaluates backlog restrictions, age limits, experience caps, and ambiguous source notes', () => {
    const oppBacklogAndAge = makeSyntheticOpportunity({
      noActiveBacklogsRequired: true,
      minAge: 18,
      maxAge: 24,
    });

    // Student with 1 active backlog fails mandatory backlog restriction
    const studentWithBacklog = makeSyntheticStudent({
      activeBacklogsCount: 1,
      ageYears: 20,
    });
    const resBacklogFail = evaluateHardOpportunityEligibility(
      oppBacklogAndAge,
      studentWithBacklog,
      { bypassCache: true }
    );
    expect(resBacklogFail.outcome).toBe('potential_mismatch');
    expect(resBacklogFail.failedMandatoryRequirements[0].fieldKey).toBe(
      'backlogs'
    );

    // Student with 0 backlogs and age 20 passes both
    const studentClean = makeSyntheticStudent({
      activeBacklogsCount: 0,
      ageYears: 20,
    });
    const resClean = evaluateHardOpportunityEligibility(
      oppBacklogAndAge,
      studentClean,
      { bypassCache: true }
    );
    expect(resClean.outcome).toBe('eligible');

    // Opportunity with ambiguous/conflicting source note -> more_information_needed
    const oppAmbiguous = makeSyntheticOpportunity({
      ambiguousEligibilityNote:
        'Source PDF lists both 2026 and 2027 batches in different paragraphs.',
    });
    const resAmbiguous = evaluateHardOpportunityEligibility(
      oppAmbiguous,
      studentClean,
      { bypassCache: true }
    );
    expect(resAmbiguous.outcome).toBe('more_information_needed');
  });

  it('8. Guarantees hard eligibility overrides relevance: a failed mandatory requirement NEVER enters eligible recommendations regardless of relevance score', () => {
    const perfectRelevanceButWrongBatch = makeSyntheticOpportunity({
      id: 'opp-high-rel-mismatch',
      eligibleBatches: [2026], // Student is 2027!
      requiredSkills: ['TypeScript', 'Python', 'React', 'SQL'],
      location: 'Bengaluru',
      workMode: 'Hybrid',
    });
    const lowerRelevanceButEligible = makeSyntheticOpportunity({
      id: 'opp-low-rel-eligible',
      title: 'Systems Research Fellowship 2027',
      category: 'Research',
      eligibleBatches: [2027],
      requiredSkills: ['Python'],
      location: 'Chennai',
      workMode: 'On-site',
    });

    const student = makeSyntheticStudent({ graduationYear: 2027 });
    const summary = buildUnifiedOpportunityRecommendations({
      opportunities: [perfectRelevanceButWrongBatch, lowerRelevanceButEligible],
      profile: student,
      referenceDate: '2026-11-01',
    });

    expect(
      summary.groups.eligibleAndRelevant.some(
        (i) => i.opp.id === 'opp-high-rel-mismatch'
      )
    ).toBe(false);
    expect(
      summary.groups.eligibleLowerRelevance.some(
        (i) => i.opp.id === 'opp-high-rel-mismatch'
      )
    ).toBe(false);
    expect(
      summary.groups.potentialMismatch.some(
        (i) => i.opp.id === 'opp-high-rel-mismatch'
      )
    ).toBe(true);
    expect(summary.eligibleCount).toBe(1);
    expect(summary.potentialMismatchCount).toBe(1);
  });

  it('9. Ranks eligible opportunities deterministically using configurable weights and caps deadline proximity boost so expiring items do not rank high solely due to expiry', () => {
    const strongFitFarDeadline = makeSyntheticOpportunity({
      id: 'opp-strong-fit',
      deadline: '2026-12-10', // 39 days away
      category: 'Internships',
      requiredSkills: ['TypeScript', 'Python', 'SQL'],
      location: 'Bengaluru',
      workMode: 'Hybrid',
    });

    const weakFitExpiringTomorrow = makeSyntheticOpportunity({
      id: 'opp-expiring-weak-fit',
      deadline: '2026-11-02', // 1 day away
      category: 'Competitions',
      title: 'General Campus Quiz Competition',
      summary: 'General quiz competition.',
      requiredSkills: [],
      location: 'Kolkata',
      workMode: 'On-site',
    });

    const student = makeSyntheticStudent();
    const summary = buildUnifiedOpportunityRecommendations({
      opportunities: [weakFitExpiringTomorrow, strongFitFarDeadline],
      profile: student,
      referenceDate: '2026-11-01',
    });

    const allEligible = [
      ...summary.groups.eligibleAndRelevant,
      ...summary.groups.eligibleLowerRelevance,
    ];
    expect(allEligible[0].opp.id).toBe('opp-strong-fit');
    expect(allEligible[0].relevanceScore).toBeGreaterThan(
      allEligible[1].relevanceScore
    );
  });

  it('10. Produces truthful recommendation, mismatch, and missing-information explanations', () => {
    const opp = makeSyntheticOpportunity();
    const student = makeSyntheticStudent();

    const relEval = evaluateOpportunityRelevanceAndExplanation({
      opp,
      profile: student,
      referenceDate: '2026-11-01',
    });
    expect(
      relEval.matchingReasons.some((r) =>
        r.includes('Matches your degree (B.Tech Computer Science) and graduation year (2027)')
      )
    ).toBe(true);
    expect(
      relEval.matchingReasons.some((r) =>
        r.includes('Your skills (TypeScript, Python, SQL) align')
      )
    ).toBe(true);

    // Detail drawer breakdown includes the same explainable evaluations
    const detailBreakdown = buildComprehensiveEligibilityBreakdown(opp, student);
    expect(detailBreakdown.canonicalOutcome).toBe('eligible');
    expect(detailBreakdown.explainableEvaluations?.length).toBeGreaterThan(0);
  });

  it('11. Excludes expired, unpublished, rejected, archived, demo, and student-withdrawn/rejected opportunities from active recommendations while preserving Saved/Applied status', () => {
    const validSavedOpp = makeSyntheticOpportunity({ id: 'opp-valid-saved' });
    const withdrawnOpp = makeSyntheticOpportunity({
      id: 'opp-withdrawn-by-student',
      title: 'Withdrawn Role',
    });
    const expiredOpp = makeSyntheticOpportunity({
      id: 'opp-expired',
      title: 'Expired Role',
      deadline: '2025-01-01',
    });
    const unpublishedOpp = makeSyntheticOpportunity({
      id: 'opp-unpublished',
      title: 'Draft Role',
      status: 'pending_review',
    });
    const demoOpp = makeSyntheticOpportunity({
      id: 'opp-demo',
      title: 'Synthetic Demo Role',
      isDemoData: true,
    });

    const applications: TrackedApplication[] = [
      {
        id: 'app-1',
        userId: 'student-prompt24-1',
        opportunityId: 'opp-valid-saved',
        opportunityTitle: validSavedOpp.title,
        organization: validSavedOpp.organization,
        category: validSavedOpp.category,
        deadline: validSavedOpp.deadline,
        officialUrl: validSavedOpp.officialUrl,
        stage: 'Saved',
        notes: '',
        reminderDate: '',
      },
      {
        id: 'app-2',
        userId: 'student-prompt24-1',
        opportunityId: 'opp-withdrawn-by-student',
        opportunityTitle: withdrawnOpp.title,
        organization: withdrawnOpp.organization,
        category: withdrawnOpp.category,
        deadline: withdrawnOpp.deadline,
        officialUrl: withdrawnOpp.officialUrl,
        stage: 'Withdrawn',
        notes: '',
        reminderDate: '',
      },
    ];

    const student = makeSyntheticStudent();
    const summary = buildUnifiedOpportunityRecommendations({
      opportunities: [
        validSavedOpp,
        withdrawnOpp,
        expiredOpp,
        unpublishedOpp,
        demoOpp,
      ],
      profile: student,
      applications,
      referenceDate: '2026-11-01',
    });

    expect(summary.totalEvaluated).toBe(1);
    expect(summary.allRankedItems[0].opp.id).toBe('opp-valid-saved');
    expect(summary.allRankedItems[0].savedStage).toBe('Saved');

    // Dashboard selector also excludes Withdrawn/Rejected
    const dashRecs = selectPersonalizedRecommendations({
      opportunities: [validSavedOpp, withdrawnOpp, expiredOpp],
      profile: student,
      applications,
      referenceDate: '2026-11-01',
    });
    expect(dashRecs.items.map((i) => i.opp.id)).toEqual(['opp-valid-saved']);
  });

  it('12. Invalidates cached eligibility evaluations automatically when Student Passport or Opportunity fields change', () => {
    clearEligibilityEvaluationCache();
    const opp = makeSyntheticOpportunity();
    const student = makeSyntheticStudent({ graduationYear: 2027 });

    const firstEval = evaluateHardOpportunityEligibility(opp, student);
    expect(firstEval.outcome).toBe('eligible');
    expect(getEligibilityEvaluationCacheStats().size).toBe(1);

    // Mutate student graduationYear -> version hash changes -> cache auto-invalidates
    const updatedStudent = makeSyntheticStudent({ graduationYear: 2029 });
    expect(computeStudentProfileEligibilityVersion(updatedStudent)).not.toBe(
      computeStudentProfileEligibilityVersion(student)
    );

    const secondEval = evaluateHardOpportunityEligibility(opp, updatedStudent);
    expect(secondEval.outcome).toBe('potential_mismatch');

    // Mutate opportunity minCgpa -> opportunity version hash changes -> cache auto-invalidates
    const stricterOpp = makeSyntheticOpportunity({ minCgpa: 9.5 });
    expect(computeOpportunityEligibilityVersion(stricterOpp)).not.toBe(
      computeOpportunityEligibilityVersion(opp)
    );
    const thirdEval = evaluateHardOpportunityEligibility(stricterOpp, student);
    expect(thirdEval.outcome).toBe('potential_mismatch');
  });

  it('13. Preserves local-only extended Passport fields (including academicScore, activeBacklogsCount, ageYears) across cloud/local merge and supports guest profiles', () => {
    const localExtended = makeSyntheticStudent({
      uid: 'guest',
      academicScore: '8.75',
      academicScoreType: 'CGPA (10-point)',
      activeBacklogsCount: 0,
      ageYears: 21,
      preferredRoles: ['Backend Systems Intern'],
    });

    const partialCloudDoc: Partial<StudentProfile> = {
      uid: 'auth-user-99',
      displayName: 'Riya Verma',
      email: 'riya@iitb.ac.in',
      degree: 'B.Tech / B.E.',
      branch: 'Computer Science & Engineering',
      graduationYear: 2027,
      academicStage: 'Third Year',
    };

    const merged = mergeCloudAndLocalProfile(
      partialCloudDoc,
      localExtended,
      'auth-user-99'
    );
    expect(merged.uid).toBe('auth-user-99');
    expect(merged.academicScore).toBe('8.75');
    expect(merged.activeBacklogsCount).toBe(0);
    expect(merged.ageYears).toBe(21);
    expect(merged.preferredRoles).toEqual(['Backend Systems Intern']);

    // Evaluate INITIAL_OPPORTUNITIES for guest profile cleanly
    const guestRecs = buildUnifiedOpportunityRecommendations({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: DEFAULT_STUDENT_PROFILE,
      referenceDate: '2026-11-01',
    });
    expect(guestRecs.totalEvaluated).toBeGreaterThan(0);
    expect(guestRecs.eligibleCount).toBeGreaterThan(0);
  });

  it('14. Enforces PostgreSQL RLS user isolation on public.student_eligibility_evaluations (Migration 0015)', async () => {
    const db = await createIsolatedPostgresInstance();
    try {
      await applyAllSqlMigrations(db);
      const repo = new StudentEligibilityEvaluationsRepository(db);

      // Seed two students and one opportunity via service_role
      await executeWithRLSContext(
        db,
        { role: 'service_role', firebaseUid: 'service' },
        async (q) => {
          await q(
            `INSERT INTO public.profiles (firebase_uid, email, display_name, primary_role)
             VALUES
               ('student-alice', 'alice@nit.ac.in', 'Alice', 'student'),
               ('student-bob', 'bob@nit.ac.in', 'Bob', 'student')
             ON CONFLICT (firebase_uid) DO NOTHING`
          );
          await q(
            `INSERT INTO public.opportunities (
               id, slug, title, provider_name, category_slug, summary, description,
               application_url, source_url, status, verification_state,
               is_verified, deadline_state, published_at, approved_by_uid
             ) VALUES (
               'opp-rls-test-24', 'opp-rls-test-24', 'RLS Verification Internship',
               'ISRO', 'internships', 'Summary', 'Description',
               'https://isro.gov.in/apply', 'https://isro.gov.in', 'published', 'verified',
               TRUE, 'open', NOW(), 'student-alice'
             ) ON CONFLICT (id) DO NOTHING`
          );
        }
      );

      // Alice saves her own cached eligibility evaluation
      const savedByAlice = await repo.upsertEvaluation(
        { role: 'authenticated', firebaseUid: 'student-alice' },
        {
          id: 'eval-alice-1',
          studentUid: 'student-alice',
          opportunityId: 'opp-rls-test-24',
          outcome: 'eligible',
          relevanceScore: 84,
          relevanceBand: 'Strong Match',
          groupBucket: 'eligible_and_relevant',
          requirementEvaluations: [{ id: 'req-degree', result: 'Pass' }],
          matchingReasons: ['Matches your degree and graduation year.'],
          mismatchReasons: [],
          missingInformation: [],
          profileVersionHash: 'pver_alice_1',
          opportunityVersionHash: 'over_opp_1',
        }
      );
      expect(savedByAlice.outcome).toBe('eligible');
      expect(savedByAlice.relevance_score).toBe(84);

      // Alice can read her own evaluation
      const readByAlice = await repo.getByStudentAndOpportunity(
        { role: 'authenticated', firebaseUid: 'student-alice' },
        'student-alice',
        'opp-rls-test-24'
      );
      expect(readByAlice).not.toBeNull();
      expect(readByAlice?.student_uid).toBe('student-alice');

      // Bob CANNOT read Alice's evaluation (RLS blocks cross-student access)
      const readByBob = await repo.getByStudentAndOpportunity(
        { role: 'authenticated', firebaseUid: 'student-bob' },
        'student-alice',
        'opp-rls-test-24'
      );
      expect(readByBob).toBeNull();

      // Bob CANNOT overwrite Alice's evaluation
      await expect(
        repo.upsertEvaluation(
          { role: 'authenticated', firebaseUid: 'student-bob' },
          {
            id: 'eval-bob-spoof',
            studentUid: 'student-alice',
            opportunityId: 'opp-rls-test-24',
            outcome: 'potential_mismatch',
            relevanceScore: 10,
            relevanceBand: 'General Track',
            groupBucket: 'potential_mismatch',
            requirementEvaluations: [],
            matchingReasons: [],
            mismatchReasons: ['Spoofed'],
            missingInformation: [],
            profileVersionHash: 'pver_spoof',
            opportunityVersionHash: 'over_spoof',
          }
        )
      ).rejects.toThrow();

      // Backward-compatible evaluateEligibility wrapper also returns Prompt 24 outcome
      const legacyCompat = evaluateEligibility(
        makeSyntheticOpportunity(),
        makeSyntheticStudent()
      );
      expect(legacyCompat.outcome).toBe('eligible');
      expect(legacyCompat.status).toBe('Eligible');
    } finally {
      await closeIsolatedPostgresInstance(db);
    }
  });
});
