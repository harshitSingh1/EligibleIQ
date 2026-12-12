import { describe, test, expect } from 'bun:test';
import {
  PATHWAY_GROUPS,
  pathwayOptions,
  examMatches,
  verifiedExplorerRecords,
  explorerResults,
} from '../student-pathways';
import {
  syncExamPassportFields,
  validateExamQualificationsList,
  mergeExamQualifications,
  parseStrictExamQualifications,
} from '@/lib/passport/exam-passport';
import { normalizeStudentPassport, validatePassportSection } from '@/lib/passport/passport-engine';
import {
  saveGuestProfileToStorage,
  loadGuestProfileFromStorage,
  clearGuestDataFromStorage,
  isolateAccountCachesOnLogout,
  mergeGuestAndAccountProfile,
  setLastAuthenticatedUid,
} from '@/lib/auth/guest-migration';
import {
  DEFAULT_STUDENT_PROFILE,
  type OpportunityRecord,
  type StudentProfile,
} from '@/lib/opportunities-data';

function makeVerifiedOpportunity(overrides: Partial<OpportunityRecord> = {}): OpportunityRecord {
  return {
    id: 'opp-gate-psu-2027',
    slug: 'opp-gate-psu-2027',
    title: 'Graduate Engineer Trainee via GATE 2027',
    organization: 'National Grid Research Corp',
    category: 'Exam-based recruitment',
    classification: 'Graduate Hiring',
    summary: 'Official public-sector graduate hiring route.',
    location: 'Bengaluru / Pan-India',
    workMode: 'On-site',
    compensation: '₹12 LPA (official pay band)',
    compensationType: 'Salary',
    deadline: '2027-06-30',
    deadlineType: 'Officially announced',
    eligibleStages: ['Final Year', 'Recent Graduate'],
    eligibleDegrees: ['B.Tech', 'B.E.'],
    eligibleBatches: [2027],
    minExperienceMonths: 0,
    maxExperienceMonths: 12,
    requiredSkills: ['Python', 'Data Structures'],
    preferredSkills: ['System Design'],
    requiredExam: 'GATE',
    officialUrl: 'https://example.org/official',
    applicationUrl: 'https://example.org/apply',
    sourceType: 'Official source',
    sourceName: 'Official Careers Portal',
    lastChecked: '2026-12-01',
    lastVerifiedAt: '2026-12-01T00:00:00.000Z',
    verificationStatus: 'officially_verified',
    status: 'published',
    isDemoData: false,
    ...overrides,
  } as OpportunityRecord;
}

describe('D03.01 Career Pathways, D03.02 Eligibility Explorer & D03.03 Exam Passport', () => {
  test('all eleven hubs are mapped across three pathway branches without invented counts', () => {
    const allOptions = pathwayOptions('all', [], 'BCA');
    expect(allOptions.length).toBe(11);
    expect(allOptions.every((o) => o.count === 0)).toBe(true);

    const work = pathwayOptions('work', [], '');
    const build = pathwayOptions('build', [], '');
    const learn = pathwayOptions('learn', [], '');
    expect(PATHWAY_GROUPS.length).toBe(3);
    expect(work.length).toBe(4);
    expect(build.length).toBe(4);
    expect(learn.length).toBe(3);
    expect(work.length + build.length + learn.length).toBe(11);

    const uniqueIds = new Set([...work, ...build, ...learn].map((o) => o.id));
    expect(uniqueIds.size).toBe(11);
  });

  test('degree filtering counts only verified live opportunities matching the exact degree', () => {
    const records: OpportunityRecord[] = [
      makeVerifiedOpportunity({
        id: 'opp-btech',
        eligibleDegrees: ['B.Tech'],
        category: 'Exam-based recruitment',
      }),
      makeVerifiedOpportunity({
        id: 'opp-draft',
        eligibleDegrees: ['B.Tech'],
        status: 'draft',
      }),
      makeVerifiedOpportunity({
        id: 'opp-demo',
        eligibleDegrees: ['B.Tech'],
        isDemoData: true,
      }),
    ];

    const btechOptions = pathwayOptions('all', records, 'B.Tech');
    const bcaOptions = pathwayOptions('all', records, 'BCA');

    expect(btechOptions.some((o) => o.count === 1)).toBe(true);
    expect(bcaOptions.every((o) => o.count === 0)).toBe(true);
  });

  test('exam matching keeps TCS iON NQT strictly separate from direct TCS NQT', () => {
    const ionRecord = { requiredExam: 'TCS iON NQT' } as OpportunityRecord;
    const tcsDriveRecord = { requiredExam: 'TCS NQT' } as OpportunityRecord;

    expect(examMatches(ionRecord, ['TCS NQT'])).toBe(false);
    expect(examMatches(tcsDriveRecord, ['TCS iON NQT'])).toBe(false);
    expect(examMatches(ionRecord, ['tcs ion nqt'])).toBe(true);
    expect(examMatches(tcsDriveRecord, ['TCS NQT'])).toBe(true);
    expect(examMatches({ ...ionRecord, requiredExam: 'None' }, ['None'])).toBe(false);
  });

  test('drafts, unverified and demo records are never treated as live opportunities', () => {
    expect(
      verifiedExplorerRecords([
        { status: 'draft' },
        { status: 'published', isDemoData: true },
        { status: 'published', verificationStatus: 'community_unverified' },
      ] as OpportunityRecord[])
    ).toEqual([]);
  });

  test('Eligibility Explorer never assumes missing experience and never overwrites saved profiles', () => {
    clearGuestDataFromStorage();
    const savedProfile = normalizeStudentPassport({
      ...DEFAULT_STUDENT_PROFILE,
      displayName: 'Saved Student',
      degree: 'M.Tech',
      graduationYear: 2027,
      skills: ['Rust'],
      qualifiedExams: ['UGC NET'],
      examQualifications: [
        {
          exam: 'UGC NET',
          paper: 'Computer Science',
          score: '99.2 percentile',
          year: '2026',
          validity: 'JRF valid 3 years',
        },
      ],
    });
    saveGuestProfileToStorage(savedProfile);

    // Ephemeral preview profile mirroring EligibilityExplorer when experience is omitted (NaN)
    const previewProfile: StudentProfile = {
      uid: 'eligibility-preview',
      displayName: '',
      email: '',
      degree: 'B.Tech',
      graduationYear: 2027,
      academicStage: 'Final Year',
      branch: '',
      institution: '',
      experienceMonths: Number.NaN,
      skills: ['Python', 'Data Structures'],
      qualifiedExams: ['GATE'],
      interests: [],
      preferredLocations: [],
      preferredWorkModes: [],
      digestFrequency: 'Paused',
      quietHours: '',
      deadlineReminderDays: [],
      role: 'student',
      onboardingCompleted: false,
      lastUpdatedAt: '',
    };

    const opp = makeVerifiedOpportunity({ minExperienceMonths: 0, maxExperienceMonths: 12 });
    const results = explorerResults([opp], previewProfile);
    expect(results.length).toBe(1);
    // Must not falsely fail experience as NaN; emits partial/confirm instead of Not eligible
    expect(results[0].assessment.status).not.toBe('Not eligible');
    const expReason = results[0].assessment.reasons.find((r) =>
      r.criterion.toLowerCase().includes('experience')
    );
    expect(expReason?.passed).toBe('confirm');
    expect(expReason?.explanation).not.toContain('NaN');

    // Exam explanation must explicitly state self-reported and never imply independent verification
    const examReason = results[0].assessment.reasons.find((r) =>
      r.criterion.toLowerCase().includes('exam')
    );
    expect(examReason?.passed).toBe('yes');
    expect(examReason?.explanation.toLowerCase()).toContain('self-reported');
    expect(examReason?.explanation.toLowerCase()).not.toContain(
      'verified in your eligibility passport'
    );

    // Saved guest profile must remain completely untouched
    const reloaded = loadGuestProfileFromStorage();
    expect(reloaded?.displayName).toBe('Saved Student');
    expect(reloaded?.degree).toBe('M.Tech');
    expect(reloaded?.graduationYear).toBe(2027);
    expect(reloaded?.examQualifications?.[0]?.exam).toBe('UGC NET');
    expect(reloaded?.examQualifications?.[0]?.score).toBe('99.2 percentile');

    clearGuestDataFromStorage();
  });

  test('Exam Passport preserves structured score/paper/year/validity, validates years, and isolates on logout', () => {
    const synced = syncExamPassportFields({
      qualifiedExams: ['TCS iON NQT'],
      examQualifications: [
        {
          exam: 'GATE',
          paper: 'CS',
          score: '742 / 1000',
          year: '2026',
          validity: 'Valid 3 years',
        },
        {
          exam: 'TCS iON NQT',
          paper: 'Cognitive + IT',
          score: '82%',
          year: '2026',
          validity: 'Valid 2 years',
        },
      ],
    });
    expect(synced.qualifiedExams).toEqual(['GATE', 'TCS iON NQT']);
    expect(synced.examQualifications).toHaveLength(2);
    expect(synced.examQualifications[0].paper).toBe('CS');

    const badYearErrors = validateExamQualificationsList([{ exam: 'GATE', year: '1850' }]);
    expect(badYearErrors.exam_0_year).toBeTruthy();

    const sectionValidation = validatePassportSection('skills', {
      ...DEFAULT_STUDENT_PROFILE,
      examQualifications: [{ exam: 'GATE', year: 'abcd' }],
    });
    expect(sectionValidation.valid).toBe(false);

    expect(() =>
      parseStrictExamQualifications([{ exam: 'GATE', year: '9999' }], (msg) => {
        throw new Error(msg);
      })
    ).toThrow('Invalid examQualifications.year');

    // Guest-to-account merge keeps TCS iON NQT and TCS NQT distinct while preserving details
    const merged = mergeExamQualifications(
      [{ exam: 'GATE', paper: 'CS', score: '750', year: '2026' }],
      [
        { exam: 'GATE', validity: 'Valid until 2029' },
        { exam: 'TCS iON NQT', score: '80%', year: '2026' },
        { exam: 'TCS NQT', paper: 'Digital', year: '2026' },
      ]
    );
    expect(merged).toHaveLength(3);
    expect(merged.find((r) => r.exam === 'GATE')?.validity).toBe('Valid until 2029');
    expect(merged.find((r) => r.exam === 'GATE')?.score).toBe('750');
    expect(merged.find((r) => r.exam === 'TCS iON NQT')?.score).toBe('80%');
    expect(merged.find((r) => r.exam === 'TCS NQT')?.paper).toBe('Digital');

    const { mergedProfile } = mergeGuestAndAccountProfile(
      normalizeStudentPassport({
        ...DEFAULT_STUDENT_PROFILE,
        examQualifications: [{ exam: 'GATE', paper: 'CS', score: '750' }],
      }),
      normalizeStudentPassport({
        ...DEFAULT_STUDENT_PROFILE,
        examQualifications: [{ exam: 'TCS iON NQT', score: '81%', year: '2026' }],
      }),
      { uid: 'uid-test-1', email: 'student@example.edu', displayName: 'Student One' }
    );
    expect(mergedProfile.qualifiedExams).toContain('GATE');
    expect(mergedProfile.qualifiedExams).toContain('TCS iON NQT');

    // Reload persistence & cross-account logout isolation
    saveGuestProfileToStorage(mergedProfile, {
      ownerType: 'authenticated_cache',
      ownerUid: 'uid-test-1',
    });
    expect(loadGuestProfileFromStorage().examQualifications).toHaveLength(2);
    setLastAuthenticatedUid('uid-test-1');
    isolateAccountCachesOnLogout('uid-test-1', {
      preserveAnonymousGuestData: true,
      vaultPendingRecords: false,
    });
    const afterLogout = loadGuestProfileFromStorage();
    expect(afterLogout.examQualifications || []).toEqual([]);
    expect(afterLogout.qualifiedExams).toEqual(DEFAULT_STUDENT_PROFILE.qualifiedExams);
  });
});
