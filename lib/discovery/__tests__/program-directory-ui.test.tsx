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
import { PROGRAMS, getEditorialProviders, getProgram } from '../program-directory';
import type { PublicOrganizationProfileView } from '@/lib/organizations/organization-engine';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import ProgramsDirectoryClient from '@/components/career/ProgramsDirectoryClient';
import InstitutionsDirectoryClient from '@/components/career/InstitutionsDirectoryClient';
import ProgramDetailView from '@/components/career/ProgramDetailView';

describe('D02.12–13 Program Library, Program Details, and Companies & Institutions UI presentation', () => {
  const sampleOrg: PublicOrganizationProfileView = {
    id: 'org-1',
    slug: 'acme-labs',
    displayName: 'Acme Research Labs',
    organizationType: 'Technology Company',
    description: 'Verified engineering organization.',
    officialWebsite: 'https://acme.example.org',
    publicLocation: 'Bengaluru, India',
    industryDomain: 'Systems Engineering',
    publicContactInfo: 'careers@acme.example.org',
    isVerified: true,
    publishedOpportunities: [],
  };

  const sampleVerifiedCycle: OpportunityRecord = {
    id: 'gsoc-2026',
    slug: 'gsoc-2026-open-cycle',
    title: 'Google Summer of Code 2026 Contributor Cycle',
    organization: 'Google',
    category: 'Open source',
    classification: 'Mentorship',
    summary: 'Official open-source mentorship cycle for university contributors.',
    location: 'Remote',
    workMode: 'Remote',
    compensation: 'Stipend by country',
    compensationType: 'Stipend',
    deadline: '2026-12-30',
    deadlineType: 'Officially announced',
    eligibleStages: ['Undergraduate', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.', 'BCA'],
    eligibleBatches: [2026, 2027],
    maxExperienceMonths: 24,
    minExperienceMonths: 0,
    requiredSkills: ['TypeScript'],
    requiredExam: 'None',
    officialUrl: 'https://summerofcode.withgoogle.com/programs/2026',
    sourceType: 'Official source',
    sourceName: 'GSoC Portal',
    lastChecked: '2026-12-11',
    lastVerifiedAt: '2026-12-11T00:00:00Z',
    verificationStatus: 'officially_verified',
    status: 'published',
    createdBy: '',
    lifecycleState: 'published',
  };

  test('ProgramsDirectoryClient renders searchable library and truthful cycle counts without inventing dates', () => {
    const html = renderToStaticMarkup(
      <ProgramsDirectoryClient
        programs={PROGRAMS}
        openCycleCounts={{ gsoc: 1 }}
        catalogueUnavailable={false}
      />
    );
    expect(html).toContain('Google Summer of Code');
    expect(html).toContain('1 verified open cycle');
    expect(html.split('/programs/gsoc')).toHaveLength(2);
    expect(html).not.toContain('Mentored open-source track');
    expect(html).toContain('/programs/gsoc');

    const unavailableHtml = renderToStaticMarkup(
      <ProgramsDirectoryClient
        programs={PROGRAMS} initialHub="virtual-experience"
        openCycleCounts={{}}
        catalogueUnavailable={true}
      />
    );
    expect(unavailableHtml).toContain('Catalogue reconnecting');
  });

  test('ProgramDetailView renders populated cycles, truthful empty states, and unavailable catalogue states', () => {
    const gsoc = getProgram('gsoc')!;
    const related = PROGRAMS.filter((p) => p.slug !== gsoc.slug && p.hub === gsoc.hub);

    const populatedHtml = renderToStaticMarkup(
      <ProgramDetailView
        program={gsoc}
        cycles={[sampleVerifiedCycle]}
        catalogueUnavailable={false}
        relatedPrograms={related}
      />
    );
    expect(populatedHtml).toContain('Google Summer of Code 2026 Contributor Cycle');
    expect(populatedHtml).toContain('/opportunities/gsoc-2026-open-cycle');
    expect(populatedHtml).toContain('Verified cycle');
    expect(populatedHtml).toContain('Listed deadline: 2026-12-30');
    expect(populatedHtml).toContain('Illustrative preparation guide, not a confirmed cycle timeline:');
    expect(populatedHtml).toContain('rel="noopener noreferrer"');
    expect(populatedHtml).toContain('/programs/outreachy');

    const emptyHtml = renderToStaticMarkup(
      <ProgramDetailView
        program={gsoc}
        cycles={[]}
        catalogueUnavailable={false}
        relatedPrograms={related}
      />
    );
    expect(emptyHtml).toContain('No verified open cycle in our catalogue');
    expect(emptyHtml).toContain('Future dates have not been confirmed here');
    expect(emptyHtml).not.toContain('Listed deadline:');
    expect(emptyHtml).not.toContain('/opportunities/gsoc-2026-open-cycle');

    const unavailableHtml = renderToStaticMarkup(
      <ProgramDetailView
        program={gsoc}
        cycles={[]}
        catalogueUnavailable={true}
        relatedPrograms={related}
      />
    );
    expect(unavailableHtml).toContain('Catalogue temporarily unavailable');
    expect(unavailableHtml).toContain('https://summerofcode.withgoogle.com/');
  });

  test('InstitutionsDirectoryClient strictly separates editorial providers from verified organization profiles', () => {
    const providers = getEditorialProviders();

    const google = providers.find(p=>p.programs.some(g=>g.slug==='gsoc'))!;
    const populatedHtml = renderToStaticMarkup(
      <InstitutionsDirectoryClient providers={[google]} organizations={[sampleOrg]} organizationsAvailable />
    );
    expect(populatedHtml).toContain('Editorial directory');
    expect(populatedHtml).toContain('Inclusion does not imply a partnership');
    expect(populatedHtml).not.toContain('Registered partner');
    expect(populatedHtml).toContain('/programs/gsoc');
    expect(populatedHtml).toContain('Official site for Google Summer of Code');
    expect(populatedHtml).toContain('Open now');

    const partnerHtml = renderToStaticMarkup(
      <InstitutionsDirectoryClient providers={[]} organizations={[sampleOrg]} organizationsAvailable />
    );
    expect(partnerHtml).toContain('Registered partner');
    expect(partnerHtml).toContain('Acme Research Labs');
    expect(partnerHtml).toContain('/organizations/acme-labs');
    expect(partnerHtml).not.toContain('Editorial directory');

    const emptyHtml = renderToStaticMarkup(
      <InstitutionsDirectoryClient providers={[]} organizations={[]} organizationsAvailable />
    );
    expect(emptyHtml).toContain('No verified organization profiles are available yet');
    expect(emptyHtml).not.toContain('Registered partner');

    const unavailableHtml = renderToStaticMarkup(
      <InstitutionsDirectoryClient
        providers={providers}
        organizations={[]}
        organizationsAvailable={false}
      />
    );
    expect(unavailableHtml).toContain('Organization directory temporarily unavailable');
  });

  test('C02.01 Program Library and Detail UI render pathway filters, availability conditions, dormant notices, and qualification distinctions', () => {
    const dirHtml = renderToStaticMarkup(
      <ProgramsDirectoryClient
        programs={PROGRAMS} initialHub="virtual-experience"
        openCycleCounts={{}}
        catalogueUnavailable={false}
      />
    );
    expect(dirHtml).toContain('Qualification pathways');
    expect(dirHtml).toContain('Early-year students');
    expect(dirHtml).toContain('International');
    expect(dirHtml).toContain('All availability states');
    expect(dirHtml).toContain('Practice simulation only (not employment)');

    const iusstf = getProgram('iusstf-khorana-bose')!;
    const dormantDetailHtml = renderToStaticMarkup(
      <ProgramDetailView
        program={iusstf}
        cycles={[]}
        catalogueUnavailable={false}
        relatedPrograms={[]}
      />
    );
    expect(dormantDetailHtml).toContain('Dormant / Verify status');
    expect(dormantDetailHtml).toContain('Availability notice');

    const tcsIon = getProgram('tcs-ion-nqt')!;
    const qualDetailHtml = renderToStaticMarkup(
      <ProgramDetailView
        program={tcsIon}
        cycles={[]}
        catalogueUnavailable={false}
        relatedPrograms={[]}
      />
    );
    expect(qualDetailHtml).toContain('Qualification Link (TCS iON NQT)');
    expect(qualDetailHtml).toContain('Job Listing Portal');
    expect(qualDetailHtml).toContain('Program <em>scope &amp; provenance.</em>');
  });
});

