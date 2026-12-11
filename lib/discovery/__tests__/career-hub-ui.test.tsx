import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
      expect(html).toContain('we never invent openings or deadlines');
      expect(html).not.toContain('/opportunities/');
    }
  });

  test('renders catalogue connection failure safely while preserving official resource links', () => {
    for (const hub of ['freshers', 'exam-to-career', 'government-tech'] as const) {
      const html = renderToStaticMarkup(<CareerHub hub={hub} openings={[]} unavailable={true} />);
      expect(html).toContain('Catalogue temporarily unavailable');
      expect(html).toContain('Use the official career resources above while we reconnect.');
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

describe('D02 experience hub rendering', () => {
  for (const hub of ['open-source', 'internships', 'hackathons'] as const) {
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
