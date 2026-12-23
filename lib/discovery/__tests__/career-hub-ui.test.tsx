import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup as renderMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

const router = {
  back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, prefetch() {},
};

function renderToStaticMarkup(element: React.ReactNode) {
  return renderMarkup(
    <AppRouterContext.Provider value={router}>{element}</AppRouterContext.Provider>
  );
}
import CareerHub from '@/components/career/CareerHub';
import type { CareerHubId } from '@/lib/discovery/career-hubs';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const SAMPLE_OPENINGS: Record<Extract<CareerHubId, 'freshers' | 'exam-to-career' | 'government-tech'>, OpportunityRecord[]> = {
  freshers: [
    {
      id: 'fresher-1',
      slug: 'graduate-software-trainee-2026',
      title: 'Graduate Software Engineer Program',
      organization: 'Acme Engineering India',
      category: 'Jobs',
      classification: 'Engineering',
      summary: 'Structured early-career graduate program for 2026 engineering cohorts.',
      location: 'Bengaluru',
      workMode: 'Hybrid',
      compensation: 'Not specified',
      compensationType: 'Salary',
      deadline: '2026-12-28',
      deadlineType: 'Officially announced',
      eligibleStages: ['Recent Graduate'],
      eligibleDegrees: ['B.Tech / B.E.', 'MCA'],
      eligibleBatches: [2026],
      maxExperienceMonths: 12,
      minExperienceMonths: 0,
      requiredSkills: ['TypeScript'],
      requiredExam: 'None',
      officialUrl: 'https://example.org/careers/graduate-program',
      sourceType: 'Official source',
      sourceName: 'Official Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
  'exam-to-career': [
    {
      id: 'exam-1',
      slug: 'partner-developer-nqt-2026',
      title: 'Associate Systems Developer',
      organization: 'Participating Tech Partner',
      category: 'Exam-based recruitment',
      classification: 'Software',
      summary: 'Hiring based on valid TCS iON NQT cognitive and IT scorecard.',
      location: 'Hyderabad',
      workMode: 'On-site',
      compensation: 'Not specified',
      compensationType: 'Salary',
      deadline: '2026-12-29',
      deadlineType: 'Officially announced',
      eligibleStages: ['Recent Graduate'],
      eligibleDegrees: ['B.Tech / B.E.', 'BCA'],
      eligibleBatches: [2026],
      maxExperienceMonths: 12,
      minExperienceMonths: 0,
      requiredSkills: ['Java'],
      requiredExam: 'TCS iON NQT',
      officialUrl: 'https://example.org/careers/ion-nqt',
      sourceType: 'Official source',
      sourceName: 'Official Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
    {
      id: 'exam-2',
      slug: 'drdo-rac-scientist-b-gate',
      title: 'Scientist B via GATE',
      organization: 'DRDO RAC',
      category: 'Government',
      classification: 'Scientific & Engineering',
      summary: 'Discipline-specific recruitment using valid GATE score.',
      location: 'New Delhi',
      workMode: 'On-site',
      compensation: 'Pay Level 10',
      compensationType: 'Salary',
      deadline: '2026-12-30',
      deadlineType: 'Officially announced',
      eligibleStages: ['Recent Graduate'],
      eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.'],
      eligibleBatches: [2025, 2026],
      maxExperienceMonths: 24,
      minExperienceMonths: 0,
      requiredSkills: ['Computer Science'],
      requiredExam: 'GATE',
      officialUrl: 'https://rac.gov.in/',
      sourceType: 'Official source',
      sourceName: 'RAC Official',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
  'government-tech': [
    {
      id: 'gov-1',
      slug: 'ibps-so-it-officer',
      title: 'Specialist IT Officer',
      organization: 'IBPS',
      category: 'Government',
      classification: 'Banking IT',
      summary: 'Public sector banking technology officer recruitment notice.',
      location: 'India',
      workMode: 'On-site',
      compensation: 'Scale I',
      compensationType: 'Salary',
      deadline: '2026-12-31',
      deadlineType: 'Officially announced',
      eligibleStages: ['Recent Graduate'],
      eligibleDegrees: ['B.Tech / B.E.', 'BCA', 'MCA'],
      eligibleBatches: [2025, 2026],
      maxExperienceMonths: 24,
      minExperienceMonths: 0,
      requiredSkills: ['Networking', 'Databases'],
      requiredExam: 'IBPS SO',
      officialUrl: 'https://www.ibps.in/',
      sourceType: 'Official source',
      sourceName: 'IBPS Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
};

describe('CareerHub UI states, links, and isolation', () => {
  test('renders populated verified openings with canonical detail links and recurring portals separated', () => {
    for (const hub of ['freshers', 'exam-to-career', 'government-tech'] as const) {
      const html = renderToStaticMarkup(
        <CareerHub hub={hub} openings={SAMPLE_OPENINGS[hub]} unavailable={false} />
      );
      expect(html).toContain('id="guides-title"');
      expect(html).toContain('id="openings-title"');
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).toContain('target="_blank"');

      for (const item of SAMPLE_OPENINGS[hub]) {
        expect(html).toContain(item.title);
        expect(html).toContain(`/opportunities/${encodeURIComponent(item.slug || item.id)}`);
      }
    }

    const examHtml = renderToStaticMarkup(
      <CareerHub hub="exam-to-career" openings={SAMPLE_OPENINGS['exam-to-career']} unavailable={false} />
    );
    expect(examHtml).toContain('<option value="GATE">GATE</option>');
    expect(examHtml).toContain('<option value="TCS iON NQT">TCS iON NQT</option>');
  });

  test('renders truthful empty states without inventing jobs or deadlines', () => {
    for (const hub of ['freshers', 'exam-to-career', 'government-tech'] as const) {
      const html = renderToStaticMarkup(<CareerHub hub={hub} openings={[]} unavailable={false} />);
      expect(html).toContain('No verified openings right now');
      expect(html).toContain('Check the official sites below for new dates.');
      expect(html).not.toContain('/opportunities/');
    }
  });

  test('renders catalogue connection failure safely while preserving official resource links', () => {
    for (const hub of ['freshers', 'exam-to-career', 'government-tech'] as const) {
      const html = renderToStaticMarkup(<CareerHub hub={hub} openings={[]} unavailable={true} />);
      expect(html).toContain('Catalogue temporarily unavailable');
      expect(html).toContain('Check the official sites below while we reconnect.');
      expect(html).toContain('https://');
      expect(html).not.toContain('No verified openings right now');
    }
  });

  test('CareerHub CSS enforces reduced motion and dark-mode scoping with zero decorative green', () => {
    const css = fs.readFileSync(
      path.join(process.cwd(), 'components/career/CareerHub.module.css'),
      'utf8'
    );
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain(':global(.dark) .shell');
    expect(css).not.toMatch(/#(?:15803d|34d399|10b981|22c55e|16a34a)/i);
  });
});

const SAMPLE_EXPERIENCE_OPENINGS: Record<
  Extract<CareerHubId, 'open-source' | 'internships' | 'hackathons'>,
  OpportunityRecord[]
> = {
  'open-source': [
    {
      id: 'oss-1',
      slug: 'gsoc-2026-contributor',
      title: 'Google Summer of Code 2026 Contributor',
      organization: 'Open Source Initiative Org',
      category: 'Open source',
      classification: 'Mentorship',
      summary: 'Mentored summer open-source project contributions across core tooling.',
      location: 'Remote',
      workMode: 'Remote',
      compensation: 'Stipend by country',
      compensationType: 'Stipend',
      deadline: '2026-12-28',
      deadlineType: 'Officially announced',
      eligibleStages: ['Final Year', 'Undergraduate'],
      eligibleDegrees: ['B.Tech / B.E.', 'BCA'],
      eligibleBatches: [2026, 2027],
      maxExperienceMonths: 24,
      minExperienceMonths: 0,
      requiredSkills: ['TypeScript'],
      requiredExam: 'None',
      officialUrl: 'https://summerofcode.withgoogle.com/',
      sourceType: 'Official source',
      sourceName: 'GSoC Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
  internships: [
    {
      id: 'int-1',
      slug: 'winter-remote-systems-intern',
      title: 'Winter Systems Engineering Intern',
      organization: 'Acme Cloud India',
      category: 'Internships',
      classification: 'Summer / Winter Cohort',
      summary: 'Winter cohort internship with explicit remote engineering mode.',
      location: 'Remote',
      workMode: 'Remote',
      compensation: 'INR 25,000 / month',
      compensationType: 'Stipend',
      deadline: '2026-12-29',
      deadlineType: 'Officially announced',
      eligibleStages: ['Pre-final Year', 'Final Year'],
      eligibleDegrees: ['B.Tech / B.E.', 'MCA'],
      eligibleBatches: [2027],
      maxExperienceMonths: 12,
      minExperienceMonths: 0,
      requiredSkills: ['Go'],
      requiredExam: 'None',
      officialUrl: 'https://internship.aicte-india.org/',
      sourceType: 'Official source',
      sourceName: 'Official Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
  hackathons: [
    {
      id: 'hack-1',
      slug: 'national-build-challenge-ppo',
      title: 'National Product Engineering Challenge',
      organization: 'Acme Tech',
      category: 'Hackathons',
      classification: 'Hiring Challenge',
      summary: 'Student build challenge with documented PPO and prize pool.',
      location: 'Hybrid',
      workMode: 'Hybrid',
      compensation: 'INR 2,00,000',
      compensationType: 'Prize Pool',
      ppoAvailable: true,
      deadline: '2026-12-30',
      deadlineType: 'Officially announced',
      eligibleStages: ['Final Year'],
      eligibleDegrees: ['B.Tech / B.E.', 'BCA'],
      eligibleBatches: [2026],
      maxExperienceMonths: 12,
      minExperienceMonths: 0,
      requiredSkills: ['React'],
      requiredExam: 'None',
      officialUrl: 'https://unstop.com/',
      sourceType: 'Official source',
      sourceName: 'Official Challenge Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
};

describe('D02 experience hub rendering', () => {
  for (const hub of ['open-source', 'internships', 'hackathons'] as const) {
    test(hub + ' renders populated openings, track workflow, and canonical detail links', () => {
      const html = renderToStaticMarkup(
        <CareerHub hub={hub} openings={SAMPLE_EXPERIENCE_OPENINGS[hub]} unavailable={false} />
      );
      expect(html).toContain('id="hub-diagram"');
      expect(html).toContain('id="guides-title"');
      expect(html).toContain('id="openings-title"');
      expect(html).toContain('rel="noopener noreferrer"');
      for (const item of SAMPLE_EXPERIENCE_OPENINGS[hub]) {
        expect(html).toContain(item.title);
        expect(html).toContain(`/opportunities/${encodeURIComponent(item.slug || item.id)}`);
      }
      if (hub === 'internships') expect(html).toContain('Remote');
      if (hub === 'hackathons') expect(html).toContain('PPO available');
    });
    test(hub + ' renders pathway and empty state', () => {
      const html = renderToStaticMarkup(<CareerHub hub={hub} openings={[]} unavailable={false} />);
      expect(html).toContain('id="hub-diagram"');
      expect(html).toContain('No verified openings right now');
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).not.toContain('/opportunities/');
    });
    test(hub + ' renders unavailable state', () => {
      const html = renderToStaticMarkup(<CareerHub hub={hub} openings={[]} unavailable={true} />);
      expect(html).toContain('Catalogue temporarily unavailable');
    });
  }
});

const SAMPLE_LEARNING_RESEARCH_OPENINGS: Record<
  Extract<CareerHubId, 'developer-programs' | 'virtual-experience' | 'research-fellowships'>,
  OpportunityRecord[]
> = {
  'developer-programs': [
    {
      id: 'dev-1',
      slug: 'google-cloud-arcade-2026',
      title: 'Google Cloud Arcade Season Cohort',
      organization: 'Google Cloud',
      category: 'Student programs',
      classification: 'Cloud Learning',
      summary: 'Hands-on Google Cloud Arcade lab sprints and verifiable skill badges.',
      location: 'Remote',
      workMode: 'Remote',
      compensation: 'Not specified',
      compensationType: 'Unpaid',
      deadline: '2026-12-28',
      deadlineType: 'Officially announced',
      eligibleStages: ['Undergraduate', 'Final Year'],
      eligibleDegrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.'],
      eligibleBatches: [2026, 2027, 2028],
      maxExperienceMonths: 24,
      minExperienceMonths: 0,
      requiredSkills: ['Cloud'],
      requiredExam: 'None',
      officialUrl: 'https://www.cloudskillsboost.google/',
      sourceType: 'Official source',
      sourceName: 'Cloud Skills Boost',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
  'virtual-experience': [
    {
      id: 'vx-1',
      slug: 'forage-backend-simulation',
      title: 'Forage Backend Engineering Job Simulation',
      organization: 'Forage Partner',
      category: 'Virtual experiences',
      classification: 'Job Simulation',
      summary: 'Self-paced backend architecture simulation for student practice.',
      location: 'Remote',
      workMode: 'Remote',
      compensation: 'Not specified',
      compensationType: 'Unpaid',
      deadline: '2026-12-29',
      deadlineType: 'Officially announced',
      eligibleStages: ['Undergraduate', 'Final Year'],
      eligibleDegrees: ['B.Tech / B.E.', 'BCA', 'MCA'],
      eligibleBatches: [2026, 2027],
      maxExperienceMonths: 24,
      minExperienceMonths: 0,
      requiredSkills: ['Node.js'],
      requiredExam: 'None',
      officialUrl: 'https://www.theforage.com/',
      sourceType: 'Official source',
      sourceName: 'Forage Official',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
  'research-fellowships': [
    {
      id: 'rf-1',
      slug: 'iasc-summer-research-fellowship',
      title: 'Summer Research Fellowship Programme',
      organization: 'Indian Academy of Sciences',
      category: 'Fellowships',
      classification: 'Research Fellowship',
      summary: 'Mentored laboratory research fellowship with documented monthly stipend.',
      location: 'Bengaluru',
      workMode: 'On-site',
      compensation: 'INR 12,500 / month',
      compensationType: 'Stipend',
      deadline: '2026-12-30',
      deadlineType: 'Officially announced',
      eligibleStages: ['Pre-final Year', 'Final Year'],
      eligibleDegrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.'],
      eligibleBatches: [2026, 2027],
      maxExperienceMonths: 24,
      minExperienceMonths: 0,
      requiredSkills: ['Research'],
      requiredExam: 'None',
      officialUrl: 'https://www.ias.ac.in/',
      sourceType: 'Official source',
      sourceName: 'IASc Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
};

describe('D02.07–09 route presentation', () => {
  for (const hub of ['developer-programs', 'virtual-experience', 'research-fellowships'] as const) {
    test(hub + ' renders populated openings, tailored safeguards, and canonical detail links', () => {
      const html = renderToStaticMarkup(
        <CareerHub
          hub={hub}
          openings={SAMPLE_LEARNING_RESEARCH_OPENINGS[hub]}
          unavailable={false}
        />
      );
      expect(html).toContain('id="hub-diagram"');
      expect(html).toContain('id="guides-title"');
      expect(html).toContain('id="openings-title"');
      expect(html).toContain('rel="noopener noreferrer"');
      for (const item of SAMPLE_LEARNING_RESEARCH_OPENINGS[hub]) {
        expect(html).toContain(item.title);
        expect(html).toContain(`/opportunities/${encodeURIComponent(item.slug || item.id)}`);
      }
      if (hub === 'virtual-experience') {
        expect(html).toContain('Simulations are not employment');
        expect(html).toContain('Practice simulation (not employment)');
      }
      if (hub === 'research-fellowships') {
        expect(html).toContain('Step 1: Pick your qualification');
        expect(html).toContain('No assumed eligibility or funding');
        expect(html).toContain('Documented funding');
      }
      expect(html).toContain('role="group" aria-label="Degree filter"');
    });

    test(hub + ' has distinct pathways and safe catalogue states', () => {
      const html = renderToStaticMarkup(<CareerHub hub={hub} openings={[]} unavailable={false} />);
      expect(html).toContain('id="hub-diagram"');
      expect(html).toContain('No verified openings right now');
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).not.toContain('/opportunities/');
      const unavailable = renderToStaticMarkup(
        <CareerHub hub={hub} openings={[]} unavailable={true} />
      );
      expect(unavailable).toContain('Catalogue temporarily unavailable');
    });
  }

  test('research-fellowships never displays Documented funding for zero or unspecified compensation', () => {
    const unfundedFixture: OpportunityRecord = {
      ...SAMPLE_LEARNING_RESEARCH_OPENINGS['research-fellowships'][0],
      id: 'rf-unfunded',
      slug: 'unfunded-lab-visit',
      title: 'Visiting Research Programme',
      compensation: 'INR 0',
      compensationType: 'Stipend',
    };
    const html = renderToStaticMarkup(
      <CareerHub hub="research-fellowships" openings={[unfundedFixture]} unavailable={false} />
    );
    expect(html).toContain('Visiting Research Programme');
    expect(html).not.toContain('Documented funding');
  });
});

const SAMPLE_FUNDING_APPRENTICE_OPENINGS: Record<
  Extract<CareerHubId, 'scholarships' | 'apprenticeships'>,
  OpportunityRecord[]
> = {
  scholarships: [
    {
      id: 'sch-1',
      slug: 'aicte-pragati-merit-scholarship',
      title: 'AICTE Pragati Merit Scholarship Scheme',
      organization: 'AICTE',
      category: 'Scholarships',
      classification: 'Merit Scholarship',
      summary: 'Technical education scholarship with official academic and income rules.',
      location: 'India',
      workMode: 'Remote',
      compensation: 'INR 50,000 / year',
      compensationType: 'Grant',
      deadline: '2026-12-30',
      deadlineType: 'Officially announced',
      eligibleStages: ['Undergraduate'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2026, 2027],
      maxExperienceMonths: 0,
      minExperienceMonths: 0,
      requiredSkills: ['Academic'],
      requiredExam: 'None',
      officialUrl: 'https://scholarships.gov.in/',
      sourceType: 'Official source',
      sourceName: 'National Scholarship Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
  apprenticeships: [
    {
      id: 'app-1',
      slug: 'bhel-nats-graduate-apprentice-2026',
      title: 'NATS Graduate Apprentice (Computer Science)',
      organization: 'BHEL',
      category: 'Apprenticeships',
      classification: 'Graduate Apprentice',
      summary: 'One-year supervised graduate apprenticeship under NATS 2.0.',
      location: 'Bengaluru',
      workMode: 'On-site',
      compensation: 'INR 9,000 / month',
      compensationType: 'Stipend',
      deadline: '2026-12-31',
      deadlineType: 'Officially announced',
      eligibleStages: ['Recent Graduate'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2025, 2026],
      maxExperienceMonths: 12,
      minExperienceMonths: 0,
      requiredSkills: ['Systems'],
      requiredExam: 'None',
      officialUrl: 'https://nats.education.gov.in/',
      sourceType: 'Official source',
      sourceName: 'NATS 2.0 Portal',
      lastChecked: '2026-12-11',
      lastVerifiedAt: '2026-12-11T00:00:00Z',
      verificationStatus: 'officially_verified',
      status: 'published',
      createdBy: '',
      lifecycleState: 'published',
    },
  ],
};

describe('D02.10–11 Scholarships & Apprenticeships route presentation', () => {
  for (const hub of ['scholarships', 'apprenticeships'] as const) {
    test(hub + ' renders populated openings, tailored safeguards, and cross-directory links', () => {
      const html = renderToStaticMarkup(
        <CareerHub
          hub={hub}
          openings={SAMPLE_FUNDING_APPRENTICE_OPENINGS[hub]}
          unavailable={false}
        />
      );
      expect(html).toContain('id="hub-diagram"');
      expect(html).toContain('id="guides-title"');
      expect(html).toContain('id="openings-title"');
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).toContain('href="/programs"');
      expect(html).toContain('href="/institutions"');

      for (const item of SAMPLE_FUNDING_APPRENTICE_OPENINGS[hub]) {
        expect(html).toContain(item.title);
        expect(html).toContain(`/opportunities/${encodeURIComponent(item.slug || item.id)}`);
      }

      if (hub === 'scholarships') {
        expect(html).toContain('Financial eligibility is never inferred');
        expect(html).toContain('Merit awards');
        expect(html).toContain('Income-based aid');
        expect(html).toContain('National schemes');
        expect(html).toContain('State schemes');
      }

      if (hub === 'apprenticeships') {
        expect(html).toContain('Supervised training, distinct portals');
        expect(html).toContain('NATS');
        expect(html).toContain('NAPS');
        expect(html).toContain('Graduate apprenticeships');
        expect(html).toContain('Technician apprenticeships');
      }
    });

    test(hub + ' renders pathways, empty state, and unavailable state safely', () => {
      const html = renderToStaticMarkup(<CareerHub hub={hub} openings={[]} unavailable={false} />);
      expect(html).toContain('id="hub-diagram"');
      expect(html).toContain('No verified openings right now');
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).not.toContain('/opportunities/');

      const unavailable = renderToStaticMarkup(
        <CareerHub hub={hub} openings={[]} unavailable={true} />
      );
      expect(unavailable).toContain('Catalogue temporarily unavailable');
    });
  }
});

import {prepareRoutes,stageRank,uniqueListings} from '@/lib/discovery/hub-planner';
import {PROGRAMS} from '@/lib/discovery/program-directory';
import type {PublicExamDefinition} from '@/lib/programs-exams/types';
import {ListingAudience} from '@/components/ListingAudience';
import {EMPTY_STUDENT_PROFILE} from '@/lib/opportunities-data';

test('exam definitions, guides and portals share one card per route',()=>{
  const defs=[{officialName:'TCS iON NQT',aliases:[],shortTitle:'NQT'},{officialName:'GATE',shortTitle:'GATE',aliases:[]},{officialName:'TCS NQT',shortTitle:'Direct drive',aliases:[]}] as PublicExamDefinition[];
  const cards=prepareRoutes('exam-to-career',PROGRAMS.filter(p=>p.hub==='exam-to-career'),defs);
  expect(cards.map(c=>c.key)).toEqual(['tcs-ion-nqt','tcs-direct-nqt','gate-psu-research','drdo-scientist-b','barc-oces-dgfs']);
  expect(cards[0].program?.slug).toBe('tcs-ion-nqt');
  expect(cards[0].exam?.officialName).toBe('TCS iON NQT');
  expect(cards[1].exam?.officialName).toBe('TCS NQT');
  expect(cards[2].exam?.officialName).toBe('GATE');
});

test('deduplicate identical openings while retaining distinct application windows',()=>{
  const job=SAMPLE_OPENINGS.freshers[0];
  expect(uniqueListings([job,{...job,id:'copy'},{...job,id:'next',deadline:'2027-03-01'}])).toHaveLength(2);
});

test('third-year Passport prioritises explicit stages, preserves unknowns and offers other years',()=>{
  const job=SAMPLE_OPENINGS.freshers[0];
  const third:OpportunityRecord={...job,id:'third',title:'Third year role',eligibleStages:['Third Year']};
  const unknown={...job,id:'unknown',title:'Unknown year role',eligibleStages:[]};
  expect(stageRank(unknown,'Third Year')).toBe(1);
  const html=renderToStaticMarkup(<ListingAudience.Provider value={{...EMPTY_STUDENT_PROFILE,academicStage:'Third Year'}}>
    <CareerHub hub="freshers" openings={[job,unknown,third,third]} unavailable={false}/>
  </ListingAudience.Provider>);
  expect(html.indexOf(third.title)).toBeGreaterThan(-1);
  expect(html.indexOf(unknown.title)).toBeGreaterThan(html.indexOf(third.title));
  expect(html).not.toContain(job.title);
  expect(html).toContain('Show other years (1)');
  expect(html).toContain('Year unspecified');
});
