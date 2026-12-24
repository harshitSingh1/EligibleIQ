import { describe, expect, test } from 'bun:test';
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
import PathwayExplorer from '@/components/career/PathwayExplorer';
import EligibilityExplorer from '@/components/career/EligibilityExplorer';
import { ExamPassportEditor, ExamPassportOverview } from '@/components/career/ExamPassportCards';
import { CAREER_HUBS } from '@/lib/discovery/career-hubs';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const SAMPLE_VERIFIED_OPPORTUNITY: OpportunityRecord = {
  id: 'opp-gate-2027',
  slug: 'opp-gate-2027',
  title: 'PSU Graduate Engineer Trainee (GATE 2027)',
  organization: 'Power Research Labs India',
  category: 'Full-Time',
  classification: 'Graduate Hiring',
  summary: 'Verified official public-sector engineering track.',
  location: 'Bengaluru',
  workMode: 'On-site',
  compensation: '₹12 LPA',
  compensationType: 'Salary',
  deadline: '2027-06-30',
  deadlineType: 'Officially announced',
  eligibleDegrees: ['B.Tech', 'B.E.'],
  eligibleBatches: [2027],
  eligibleStages: ['Final Year'],
  minExperienceMonths: 0,
  maxExperienceMonths: 12,
  requiredSkills: ['Python'],
  preferredSkills: [],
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
} as OpportunityRecord;

describe('D03.01–D03.03 Student Tools SSR UI', () => {
  test('PathwayExplorer renders three routes linking each guide once', () => {
    const html = renderToStaticMarkup(
      React.createElement(PathwayExplorer, {
        records: [SAMPLE_VERIFIED_OPPORTUNITY],
        unavailable: false,
      })
    );

    expect(html).toContain('Career pathways');
    expect(html).toContain('Your starting point');
    expect(html.split('Why it matters. ')).toHaveLength(12);
    expect(html).toContain('A merged contribution');
    expect(html).toContain('Study stage');
    for (const hubId of Object.keys(CAREER_HUBS)) {
      expect(html.split(`/programs?hub=${hubId}"`)).toHaveLength(2);
    }
    expect(html).toContain('Check my Passport matches');
  });

  test('PathwayExplorer displays truthful unavailable notice when catalogue fails', () => {
    const html = renderToStaticMarkup(
      React.createElement(PathwayExplorer, {
        records: [],
        unavailable: true,
      })
    );

    expect(html).toContain('Catalogue unavailable');
    expect(html).toContain('Retry');
    expect(html).not.toContain('0 openings');
  });

  test('EligibilityExplorer renders compact visual questionnaire and non-overwrite safeguard', () => {
    const html = renderToStaticMarkup(
      React.createElement(EligibilityExplorer, {
        records: [SAMPLE_VERIFIED_OPPORTUNITY],
        unavailable: false,
      })
    );

    expect(html).toContain('Eligibility Explorer');
    expect(html).toContain('Private, temporary preview. Nothing is saved.');
    expect(html).toContain('Not specified (Skip)');
    expect(html).toContain('TCS iON NQT is an independent assessment scorecard');
    expect(html).toContain('/?tab=passport&amp;section=skills');
  });

  test('EligibilityExplorer displays truthful unavailable state when catalogue is offline', () => {
    const html = renderToStaticMarkup(
      React.createElement(EligibilityExplorer, {
        records: [],
        unavailable: true,
      })
    );

    expect(html).toContain('Catalogue temporarily unavailable');
  });

  test('ExamPassportEditor renders preset cards, structured inputs, and TCS iON NQT guardrail', () => {
    const html = renderToStaticMarkup(
      React.createElement(ExamPassportEditor, {
        qualifiedExams: ['GATE', 'TCS iON NQT'],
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
          },
        ],
        onChange: () => {},
      })
    );

    expect(html).toContain('Self-reported only');
    expect(html).toContain('TCS iON NQT');
    expect(html).toContain('never equated with direct TCS company recruitment');
    expect(html).toContain('742 / 1000');
    expect(html).toContain('Valid 3 years');
    expect(html).toContain('Cognitive + IT');
  });

  test('ExamPassportOverview renders saved qualification cards and exact live exam matches only', () => {
    const html = renderToStaticMarkup(
      React.createElement(ExamPassportOverview, {
        qualifiedExams: ['GATE', 'TCS iON NQT'],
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
          },
        ],
        opportunities: [
          SAMPLE_VERIFIED_OPPORTUNITY,
          {
            ...SAMPLE_VERIFIED_OPPORTUNITY,
            id: 'opp-tcs-direct',
            slug: 'opp-tcs-direct',
            title: 'TCS Direct Hiring Drive',
            requiredExam: 'TCS NQT',
          },
        ],
        onManageExams: () => {},
      })
    );

    expect(html).toContain('Self-reported · Unverified');
    expect(html).toContain('PSU Graduate Engineer Trainee (GATE 2027)');
    // TCS iON NQT must NOT match a direct TCS NQT opportunity
    expect(html).not.toContain('TCS Direct Hiring Drive');
    expect(html).toContain('/careers/exam-to-career');
  });
});
