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
import fs from 'node:fs';
import path from 'node:path';
import OpportunityTools from '@/components/career/OpportunityTools';
import EditorialCollectionsShowcase from '@/components/career/EditorialCollectionsShowcase';
import { OpportunityCard } from '@/components/ui/design-system';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const REF_ISO = '2026-12-12T08:00:00.000Z';

const SAMPLE_GOV_IT: OpportunityRecord = {
  id: 'opp-gov-it-2026',
  slug: 'opp-gov-it-2026',
  title: 'NIC Software Engineer',
  organization: 'National Informatics Centre',
  category: 'Government',
  classification: 'Software',
  summary: 'Public sector computing role.',
  location: 'New Delhi',
  workMode: 'On-site',
  compensation: 'Level 10 Pay Matrix',
  compensationType: 'Salary',
  deadline: '2026-12-30',
  deadlineType: 'Officially announced',
  assessmentDate: '2026-12-28',
  eligibleDegrees: ['B.Tech', 'B.E.'],
  eligibleBatches: [2026],
  eligibleStages: ['Recent Graduate'],
  minExperienceMonths: 0,
  maxExperienceMonths: 12,
  requiredSkills: ['Python', 'SQL'],
  requiredExam: 'GATE',
  selectionProcess: 'GATE Shortlist -> Technical Interview -> Document Verification',
  officialUrl: 'https://example.org/nic',
  applicationUrl: 'https://example.org/nic/apply',
  sourceType: 'Official source',
  sourceName: 'Official Portal',
  lastChecked: '2026-12-10',
  lastVerifiedAt: '2026-12-10T00:00:00.000Z',
  verificationStatus: 'officially_verified',
  status: 'published',
  createdBy: '',
};

const SAMPLE_FELLOWSHIP: OpportunityRecord = {
  ...SAMPLE_GOV_IT,
  id: 'opp-fellowship-2027',
  slug: 'opp-fellowship-2027',
  title: 'Summer Research Fellowship',
  organization: 'IISc Research Lab',
  category: 'Fellowships',
  classification: 'Research',
  workMode: 'Hybrid',
  location: 'Bengaluru',
  compensation: 'INR 35,000 / month',
  applicationFee: 'INR 250',
  deadline: '2027-01-14',
  assessmentDate: undefined,
  requiredExam: 'None',
  requiredDocuments: ['SOP', 'Transcripts'],
  selectionProcess: 'Proposal Review -> Faculty Interview',
};

describe('D03.04–D03.06 Opportunity Tools SSR UI & Integration', () => {
  test('D03.04 Calendar renders colour-coded event types, upcoming IST timeline, and mobile agenda toggle', () => {
    const html = renderToStaticMarkup(
      React.createElement(OpportunityTools, {
        tool: 'calendar',
        records: [SAMPLE_GOV_IT, SAMPLE_FELLOWSHIP],
        unavailable: false,
        referenceIso: REF_ISO,
      })
    );

    expect(html).toContain('Opportunity Calendar');
    expect(html).toContain('Applications open');
    expect(html).toContain('Application deadline');
    expect(html).toContain('Assessment date');
    expect(html).toContain('Agenda timeline');
    expect(html).toContain('Month grid');
    expect(html).toContain('NIC Software Engineer');
    expect(html).toContain('Dates shown in IST');
    expect(html).toContain('/opportunity-comparison?compare=opp-gov-it-2026');
  });

  test('D03.04 Calendar displays unavailable catalogue notice cleanly', () => {
    const html = renderToStaticMarkup(
      React.createElement(OpportunityTools, {
        tool: 'calendar',
        records: [],
        unavailable: true,
        referenceIso: REF_ISO,
      })
    );

    expect(html).toContain('Catalogue temporarily unavailable');
  });

  test('D03.05 Collections renders editorial categories, dimensional SVGs, and verified cards', () => {
    const html = renderToStaticMarkup(
      React.createElement(EditorialCollectionsShowcase, {
        records: [SAMPLE_GOV_IT, SAMPLE_FELLOWSHIP],
        referenceIso: REF_ISO,
        initialCollectionId: 'gov-it',
      })
    );

    expect(html).toContain('<svg');
    expect(html).toContain('First-year launchpad');
    expect(html).toContain('Government IT careers');
    expect(html).toContain('NIC Software Engineer');
    expect(html).toContain('/careers/government-tech');
    expect(html).toContain('/opportunity-comparison?compare=opp-gov-it-2026');
  });

  test('D03.06 Comparison renders sticky headings, differences, selection stages, and truthful missing fees', () => {
    const html = renderToStaticMarkup(
      React.createElement(OpportunityTools, {
        tool: 'compare',
        records: [SAMPLE_GOV_IT, SAMPLE_FELLOWSHIP],
        unavailable: false,
        referenceIso: REF_ISO,
        initialCompareIds: ['opp-gov-it-2026', 'opp-fellowship-2027'],
      })
    );

    expect(html).toContain('Opportunity Comparison');
    expect(html).toContain('2/3 selected');
    expect(html).toContain('Show differences only');
    expect(html).toContain('Differs');
    expect(html).toContain('Not specified');
    expect(html).toContain('INR 250');
    expect(html).toContain('GATE Shortlist');
    expect(html).toContain('Faculty Interview');
    expect(html).toContain('never treated as free or unrestricted');
  });

  test('D03.06 Comparison prompts cleanly when fewer than two openings are chosen', () => {
    const html = renderToStaticMarkup(
      React.createElement(OpportunityTools, {
        tool: 'compare',
        records: [SAMPLE_GOV_IT, SAMPLE_FELLOWSHIP],
        unavailable: false,
        referenceIso: REF_ISO,
        initialCompareIds: ['opp-gov-it-2026'],
      })
    );

    expect(html).toContain('1/3 selected');
    expect(html).toContain('Select one more opening to start comparing');
  });

  test('Comparison entry points and unified Collections navigation exist across OpportunityCard, CareerHub, Detail Drawer, Public Detail, and OpportunityRadarApp', () => {
    const cardHtml = renderToStaticMarkup(
      React.createElement(OpportunityCard, {
        opportunity: SAMPLE_GOV_IT,
        eligibility: {
          status: 'Likely eligible',
          passportState: 'Likely eligible',
          summary: 'Eligible',
          reasons: [],
          missingFields: [],
          ruleChecks: [],
        } as never,
        onInspect: () => {},
      })
    );
    expect(cardHtml).toContain('/opportunity-comparison?compare=opp-gov-it-2026');

    const radarSource = fs.readFileSync(
      path.join(process.cwd(), 'components/OpportunityRadarApp.tsx'),
      'utf8'
    );
    const hubSource = fs.readFileSync(
      path.join(process.cwd(), 'components/career/CareerHub.tsx'),
      'utf8'
    );
    const drawerSource = fs.readFileSync(
      path.join(process.cwd(), 'components/OpportunityDetailDrawer.tsx'),
      'utf8'
    );
    const publicDetailSource = fs.readFileSync(
      path.join(process.cwd(), 'app/opportunities/[id]/PublicOpportunityDetailClient.tsx'),
      'utf8'
    );

    expect(radarSource).toContain('EditorialCollectionsShowcase');
    const nav = fs.readFileSync(path.join(process.cwd(),'components/SiteNavigation.tsx'),'utf8');
    expect(nav).toContain('/opportunity-comparison');
    expect(nav).toContain('/opportunity-calendar');
    expect(hubSource).toContain('/opportunity-comparison?compare=');
    expect(drawerSource).toContain('/opportunity-comparison?compare=');
    expect(publicDetailSource).toContain('/opportunity-comparison?compare=');
  });
});
