import { describe, expect, test } from 'bun:test';
import {
  CAREER_HUBS,
  EXAM_PATHWAYS,
  FRESHER_TRACKS,
  GOV_TECH_ROUTES,
  classifyFresherTrack,
  classifyGovTechRoute,
  hasDocumentedMonetaryFunding,
  isVirtualSimulationRecord,
  matchesCareerHub,
  matchesExperienceTrack,
  matchesExamPathway,
  matchesHubDegree,
  selectCareerHubOpenings,
} from '../career-hubs';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const record: OpportunityRecord = {
  id: 'hub-test-record',
  title: 'Graduate Software Engineer',
  organization: 'Test organization',
  category: 'Jobs',
  classification: 'Engineering',
  summary: 'Test-only record',
  location: 'India',
  workMode: 'On-site',
  compensation: 'Not specified',
  compensationType: 'Salary',
  deadline: '2026-12-28',
  deadlineType: 'Officially announced',
  eligibleStages: ['Recent Graduate'],
  eligibleDegrees: ['B.Tech'],
  eligibleBatches: [],
  maxExperienceMonths: 24,
  minExperienceMonths: 0,
  requiredSkills: [],
  requiredExam: 'None',
  officialUrl: 'https://example.org/careers',
  sourceType: 'Official source',
  sourceName: 'Test source',
  lastChecked: '2026-12-11',
  lastVerifiedAt: '2026-12-11T00:00:00Z',
  verificationStatus: 'officially_verified',
  status: 'published',
  createdBy: '',
  lifecycleState: 'published',
};

describe('career hubs', () => {
  test('freshers require relevant stage and no explicit minimum experience', () => {
    expect(matchesCareerHub(record, 'freshers')).toBe(true);
    expect(matchesCareerHub({ ...record, minExperienceMonths: 12 }, 'freshers')).toBe(false);
    expect(matchesCareerHub({ ...record, eligibleStages: [] }, 'freshers')).toBe(false);
  });

  test('fresher tracks distinguish off-campus, graduate programs, trainee roles, and entry-level jobs', () => {
    expect(FRESHER_TRACKS.map((t) => t.id)).toEqual([
      'off_campus',
      'graduate_program',
      'trainee',
      'entry_level',
    ]);
    expect(
      classifyFresherTrack({ ...record, title: 'Off-Campus Software Engineer Drive' })
    ).toBe('off_campus');
    expect(
      classifyFresherTrack({ ...record, title: 'Graduate Engineer Rotational Program' })
    ).toBe('graduate_program');
    expect(
      classifyFresherTrack({ ...record, title: 'NATS Graduate Apprentice Trainee' })
    ).toBe('trainee');
    expect(
      classifyFresherTrack({ ...record, title: 'Junior Backend Developer' })
    ).toBe('entry_level');
  });

  test('exam pathway requires explicit exam criterion and separates TCS iON NQT, TCS company hiring, and GATE', () => {
    expect(matchesCareerHub(record, 'exam-to-career')).toBe(false);
    expect(matchesCareerHub({ ...record, requiredExam: 'TCS NQT' }, 'exam-to-career')).toBe(
      true
    );
    expect(matchesCareerHub({ ...record, requiredExam: 'Unknown' }, 'exam-to-career')).toBe(
      false
    );

    expect(EXAM_PATHWAYS.map((p) => p.id)).toEqual(['tcs_ion_nqt', 'tcs_company', 'gate']);
    const ionListing: OpportunityRecord = {
      ...record,
      organization: 'External Partner Co.',
      requiredExam: 'TCS iON NQT',
    };
    const tcsListing: OpportunityRecord = {
      ...record,
      organization: 'Tata Consultancy Services',
      title: 'TCS Ninja Graduate Drive',
      requiredExam: 'TCS NQT',
    };
    const gateListing: OpportunityRecord = {
      ...record,
      category: 'Government',
      organization: 'DRDO RAC',
      requiredExam: 'GATE',
    };

    expect(matchesExamPathway(ionListing, 'tcs_ion_nqt')).toBe(true);
    expect(matchesExamPathway(ionListing, 'tcs_company')).toBe(false);
    expect(matchesExamPathway(tcsListing, 'tcs_company')).toBe(true);
    expect(matchesExamPathway(gateListing, 'gate')).toBe(true);
    expect(matchesExamPathway(gateListing, 'tcs_ion_nqt')).toBe(false);
  });

  test('government technology excludes unrelated government roles and groups domain routes cleanly', () => {
    expect(
      matchesCareerHub(
        { ...record, category: 'Government', title: 'Scientist B' },
        'government-tech'
      )
    ).toBe(true);
    expect(
      matchesCareerHub(
        { ...record, category: 'Government', title: 'Clerk', classification: 'Administration' },
        'government-tech'
      )
    ).toBe(false);

    expect(GOV_TECH_ROUTES.map((r) => r.id)).toEqual([
      'scientific',
      'defence_rd',
      'banking_it',
      'psu',
      'digital_gov',
    ]);
    expect(
      classifyGovTechRoute({ ...record, organization: 'ISRO', category: 'Government' })
    ).toBe('scientific');
    expect(
      classifyGovTechRoute({ ...record, organization: 'DRDO RAC', category: 'Government' })
    ).toBe('defence_rd');
    expect(
      classifyGovTechRoute({
        ...record,
        organization: 'IBPS',
        title: 'Specialist IT Officer',
        category: 'Government',
      })
    ).toBe('banking_it');
    expect(
      classifyGovTechRoute({ ...record, organization: 'POWERGRID', category: 'Government' })
    ).toBe('psu');
    expect(
      classifyGovTechRoute({ ...record, organization: 'NIC / NIELIT', category: 'Government' })
    ).toBe('digital_gov');
  });

  test('degree filters never infer unspecified degrees', () => {
    expect(matchesHubDegree(record, 'B.Tech / B.E.')).toBe(true);
    expect(matchesHubDegree(record, 'BCA')).toBe(false);
    expect(matchesHubDegree({ ...record, eligibleDegrees: [] }, 'B.Tech / B.E.')).toBe(false);
  });

  test('exclude demo, unverified, unsafe and expired records', () => {
    const now = new Date('2026-12-11T12:00:00Z');
    expect(
      selectCareerHubOpenings(
        [
          { ...record, isDemoData: true },
          { ...record, verificationStatus: 'needs_review' },
          { ...record, officialUrl: 'javascript:alert(1)' },
          { ...record, deadline: '2026-12-10' },
        ],
        'freshers',
        now
      )
    ).toEqual([]);
  });

  test('career hub configs expose valid public https portal links', () => {
    for (const hub of Object.values(CAREER_HUBS)) {
      expect(hub.guides.length).toBeGreaterThanOrEqual(3);
      for (const guide of hub.guides) {
        expect(guide.url.startsWith('https://')).toBe(true);
      }
    }
  });
});

describe('experience hubs', () => {
  test('categories separate source, internships and competitions and keep virtual simulations separate', () => {
    expect(matchesCareerHub({ ...record, category: 'Open source' }, 'open-source')).toBe(true);
    expect(
      matchesCareerHub(
        { ...record, category: 'Research', title: 'Summer research internship' },
        'internships'
      )
    ).toBe(true);
    expect(matchesCareerHub({ ...record, category: 'Competitions' }, 'hackathons')).toBe(true);
    expect(matchesCareerHub({ ...record, category: 'Virtual experiences' }, 'internships')).toBe(
      false
    );
    expect(
      matchesCareerHub(
        {
          ...record,
          category: 'Virtual experiences',
          title: 'Virtual Software Engineering Internship Simulation',
        },
        'internships'
      )
    ).toBe(false);
    expect(matchesCareerHub(record, 'hackathons')).toBe(false);
  });

  test('program and season matching use explicit evidence', () => {
    expect(
      matchesExperienceTrack({ ...record, title: 'Google Summer of Code' }, 'open-source', 'gsoc')
    ).toBe(true);
    expect(
      matchesExperienceTrack({ ...record, title: 'Winter internship' }, 'internships', 'winter')
    ).toBe(true);
    expect(
      matchesExperienceTrack({ ...record, title: 'Winter internship' }, 'internships', 'summer')
    ).toBe(false);
    expect(
      matchesExperienceTrack({ ...record, workMode: 'Remote' }, 'internships', 'remote')
    ).toBe(true);
    expect(
      matchesExperienceTrack({ ...record, workMode: 'Hybrid' }, 'internships', 'remote')
    ).toBe(false);
    expect(matchesExperienceTrack(record, 'internships', 'remote')).toBe(false);
  });

  test('PPO, hiring outcomes, and prizes are never inferred without explicit evidence', () => {
    expect(matchesExperienceTrack({ ...record, ppoAvailable: true }, 'hackathons', 'ppo')).toBe(
      true
    );
    expect(matchesExperienceTrack({ ...record, ppoAvailable: false }, 'hackathons', 'ppo')).toBe(
      false
    );
    expect(
      matchesExperienceTrack(
        { ...record, category: 'Hackathons', title: 'Campus Hackathon with possible PPO' },
        'hackathons',
        'ppo'
      )
    ).toBe(false);

    expect(
      matchesExperienceTrack(
        { ...record, category: 'Hackathons', title: 'Annual Student Build Sprint' },
        'hackathons',
        'hiring'
      )
    ).toBe(false);
    expect(
      matchesExperienceTrack(
        {
          ...record,
          category: 'Hackathons',
          title: 'Campus Coding Hiring Challenge',
        },
        'hackathons',
        'hiring'
      )
    ).toBe(true);

    expect(
      matchesExperienceTrack(
        { ...record, compensationType: 'Prize Pool', compensation: 'Not specified' },
        'hackathons',
        'prize'
      )
    ).toBe(false);
    expect(
      matchesExperienceTrack(
        { ...record, compensationType: 'Prize Pool', compensation: 'TBA' },
        'hackathons',
        'prize'
      )
    ).toBe(false);
    expect(
      matchesExperienceTrack(
        { ...record, compensationType: 'Stipend', compensation: 'INR 10000' },
        'hackathons',
        'prize'
      )
    ).toBe(false);
    expect(
      matchesExperienceTrack(
        { ...record, compensationType: 'Prize Pool', compensation: 'INR 10000' },
        'hackathons',
        'prize'
      )
    ).toBe(true);
    expect(matchesExperienceTrack(record, 'hackathons', 'unknown')).toBe(false);
  });
});

describe('D02.07–09 experience classification', () => {
  test('developer programs are distinct from employment and cover arcade, community, ambassador, and learning', () => {
    const arcade = { ...record, category: 'Student programs' as const, title: 'Google Cloud Arcade' };
    expect(matchesCareerHub(arcade, 'developer-programs')).toBe(true);
    expect(matchesExperienceTrack(arcade, 'developer-programs', 'arcade')).toBe(true);
    expect(matchesCareerHub(arcade, 'freshers')).toBe(false);
    expect(
      matchesCareerHub(
        { ...arcade, title: 'General student grant', classification: 'General', summary: 'General' },
        'developer-programs'
      )
    ).toBe(false);
    expect(
      matchesExperienceTrack(
        { ...arcade, title: 'GDG Campus Developer Community' },
        'developer-programs',
        'community'
      )
    ).toBe(true);
    expect(
      matchesExperienceTrack(
        { ...arcade, title: 'Student Ambassador Program' },
        'developer-programs',
        'ambassador'
      )
    ).toBe(true);
    expect(
      matchesExperienceTrack(
        { ...arcade, title: 'Cloud Skill Challenge' },
        'developer-programs',
        'learning'
      )
    ).toBe(true);
  });

  test('simulations never match actual employment, internships, industry training, or guided projects', () => {
    const simulation = {
      ...record,
      category: 'Virtual experiences' as const,
      title: 'Forage job simulation',
      summary: 'Sample training project simulation for students',
    };
    expect(isVirtualSimulationRecord(simulation)).toBe(true);
    expect(matchesCareerHub(simulation, 'virtual-experience')).toBe(true);
    expect(matchesCareerHub(simulation, 'internships')).toBe(false);
    expect(matchesCareerHub(simulation, 'freshers')).toBe(false);
    expect(matchesExperienceTrack(simulation, 'virtual-experience', 'simulation')).toBe(true);
    expect(
      matchesExperienceTrack(
        { ...simulation, title: 'Forage virtual internship simulation' },
        'virtual-experience',
        'virtual-internship'
      )
    ).toBe(false);
    expect(matchesExperienceTrack(simulation, 'virtual-experience', 'industry')).toBe(false);
    expect(matchesExperienceTrack(simulation, 'virtual-experience', 'project')).toBe(false);

    // Even if miscategorized as Jobs, Internships, or Research, simulations must never classify as employment/internships
    const miscategorizedJobSim: OpportunityRecord = {
      ...record,
      category: 'Jobs',
      title: 'Cloud Architecture Job Simulation',
      summary: 'Self-paced simulated work experience on Forage',
    };
    const miscategorizedInternSim: OpportunityRecord = {
      ...record,
      category: 'Internships',
      title: 'Simulated Software Internship',
      summary: 'Self-paced practice tasks',
    };
    expect(isVirtualSimulationRecord(miscategorizedJobSim)).toBe(true);
    expect(isVirtualSimulationRecord(miscategorizedInternSim)).toBe(true);
    expect(matchesCareerHub(miscategorizedJobSim, 'freshers')).toBe(false);
    expect(matchesCareerHub(miscategorizedInternSim, 'internships')).toBe(false);
    expect(
      matchesCareerHub(
        { ...miscategorizedInternSim, category: 'Research', title: 'Research Job Sim' },
        'research-fellowships'
      )
    ).toBe(false);

    expect(
      matchesExperienceTrack(
        {
          ...record,
          category: 'Virtual experiences',
          title: 'AICTE Supervised Virtual Internship',
          summary: 'Mentored virtual internship track',
        },
        'virtual-experience',
        'virtual-internship'
      )
    ).toBe(true);
  });

  test('funding strictly requires positive documented monetary compensation and rejects zeros, durations, and placeholders', () => {
    const research = {
      ...record,
      category: 'Research' as const,
      title: 'Research internship',
      compensationType: 'Stipend' as const,
    };
    expect(matchesCareerHub(research, 'research-fellowships')).toBe(true);
    expect(matchesExperienceTrack(research, 'research-fellowships', 'research-internship')).toBe(
      true
    );

    const invalidFundingCases = [
      'Not specified',
      'TBD',
      'TBA',
      'N/A',
      'Unpaid',
      'No stipend',
      'Not disclosed',
      'Varies by lab',
      'INR 0',
      '₹0 / month',
      '$0.00',
      '8 weeks',
      '6 months',
      '2026 cohort',
      'Phase 2',
      'Stipend provided',
    ];
    for (const compensation of invalidFundingCases) {
      expect(hasDocumentedMonetaryFunding({ ...research, compensation })).toBe(false);
      expect(
        matchesExperienceTrack({ ...research, compensation }, 'research-fellowships', 'funded')
      ).toBe(false);
    }

    // Wrong compensation type must never pass even with numeric currency string
    expect(
      hasDocumentedMonetaryFunding({
        ...research,
        compensationType: 'Unpaid',
        compensation: 'INR 15,000 / month',
      })
    ).toBe(false);

    const validFundingCases = [
      { compensationType: 'Stipend' as const, compensation: 'INR 15000 per month' },
      { compensationType: 'Stipend' as const, compensation: '₹25,000 / month' },
      { compensationType: 'Stipend' as const, compensation: 'Rs. 37,000 + HRA' },
      { compensationType: 'Grant / Scholarship' as const, compensation: '$1,500 research grant' },
      { compensationType: 'Grant / Scholarship' as const, compensation: '2.5 Lakhs grant' },
      { compensationType: 'Stipend' as const, compensation: '12,500 / month' },
    ];
    for (const c of validFundingCases) {
      expect(hasDocumentedMonetaryFunding({ ...research, ...c })).toBe(true);
      expect(
        matchesExperienceTrack({ ...research, ...c }, 'research-fellowships', 'funded')
      ).toBe(true);
    }

    expect(matchesCareerHub({ ...research, category: 'Fellowships' }, 'research-fellowships')).toBe(
      true
    );
  });
});

describe('D02.10 Scholarships and D02.11 Apprenticeships', () => {
  test('scholarships tracks distinguish merit, income-based, national, and state without inferring financial eligibility', () => {
    const genericScholarship: OpportunityRecord = {
      ...record,
      id: 'sch-generic',
      category: 'Scholarships',
      title: 'STEM Undergraduate Scholarship',
      classification: 'Scholarship',
      summary: 'Annual education grant for undergraduate students.',
    };
    const incomeBased: OpportunityRecord = {
      ...genericScholarship,
      id: 'sch-need',
      title: 'Merit-cum-Means Financial Assistance Scheme',
      summary: 'Income-based scholarship with official annual income criteria.',
    };
    const national: OpportunityRecord = {
      ...genericScholarship,
      id: 'sch-national',
      title: 'Central Sector Scheme of Scholarships',
      summary: 'National scholarship hosted by central government ministry.',
    };
    const state: OpportunityRecord = {
      ...genericScholarship,
      id: 'sch-state',
      title: 'Karnataka State Scholarship Post-Matric',
      summary: 'State government funding for domiciled students.',
    };

    expect(matchesCareerHub(genericScholarship, 'scholarships')).toBe(true);
    expect(matchesCareerHub(record, 'scholarships')).toBe(false);

    expect(matchesExperienceTrack(genericScholarship, 'scholarships', 'need')).toBe(false);
    expect(matchesExperienceTrack(genericScholarship, 'scholarships', 'merit')).toBe(false);
    expect(matchesExperienceTrack(genericScholarship, 'scholarships', 'national')).toBe(false);
    expect(matchesExperienceTrack(genericScholarship, 'scholarships', 'state')).toBe(false);

    expect(matchesExperienceTrack(incomeBased, 'scholarships', 'need')).toBe(true);
    expect(matchesExperienceTrack(incomeBased, 'scholarships', 'merit')).toBe(true);
    expect(matchesExperienceTrack(national, 'scholarships', 'national')).toBe(true);
    expect(matchesExperienceTrack(national, 'scholarships', 'state')).toBe(false);
    expect(matchesExperienceTrack(state, 'scholarships', 'state')).toBe(true);
    expect(matchesExperienceTrack(state, 'scholarships', 'national')).toBe(false);
  });

  test('apprenticeships tracks cleanly distinguish NATS, NAPS, graduate, and technician routes', () => {
    const natsGraduate: OpportunityRecord = {
      ...record,
      id: 'app-nats',
      category: 'Apprenticeships',
      title: 'NATS Graduate Apprentice (Computer Science)',
      classification: 'Apprenticeship',
      summary: 'National Apprenticeship Training Scheme degree graduate training.',
    };
    const napsTechnician: OpportunityRecord = {
      ...record,
      id: 'app-naps',
      category: 'Apprenticeships',
      title: 'NAPS Technician Apprentice - Electrical Trade',
      classification: 'Apprenticeship',
      summary: 'National Apprenticeship Promotion Scheme trade apprentice notice.',
    };

    expect(matchesCareerHub(natsGraduate, 'apprenticeships')).toBe(true);
    expect(matchesCareerHub(record, 'apprenticeships')).toBe(false);

    expect(matchesExperienceTrack(natsGraduate, 'apprenticeships', 'nats')).toBe(true);
    expect(matchesExperienceTrack(natsGraduate, 'apprenticeships', 'graduate')).toBe(true);
    expect(matchesExperienceTrack(natsGraduate, 'apprenticeships', 'naps')).toBe(false);
    expect(matchesExperienceTrack(natsGraduate, 'apprenticeships', 'technician')).toBe(false);

    expect(matchesExperienceTrack(napsTechnician, 'apprenticeships', 'naps')).toBe(true);
    expect(matchesExperienceTrack(napsTechnician, 'apprenticeships', 'technician')).toBe(true);
    expect(matchesExperienceTrack(napsTechnician, 'apprenticeships', 'nats')).toBe(false);
    expect(matchesExperienceTrack(napsTechnician, 'apprenticeships', 'graduate')).toBe(false);
  });
});
