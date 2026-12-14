import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  PROGRAMS,
  getEditorialProviders,
  getProgram,
  selectProgramCycles,
} from '../program-directory';
import { CAREER_HUBS, EXPERIENCE_TRACKS } from '../career-hubs';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const NOW = new Date('2026-12-11T00:00:00Z');

function makeVerifiedRecord(overrides: Partial<OpportunityRecord> = {}): OpportunityRecord {
  return {
    id: 'gsoc-2026',
    slug: 'gsoc-2026-open-cycle',
    title: 'Google Summer of Code 2026 Contributor Cycle',
    organization: 'Google',
    category: 'Open source',
    classification: 'Mentorship',
    summary: 'Official open-source mentorship cycle.',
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
    ...overrides,
  };
}

function assertOfficialHttpsUrl(rawUrl: string) {
  const parsed = new URL(rawUrl);
  expect(parsed.protocol).toBe('https:');
  expect(parsed.hostname.length).toBeGreaterThan(3);
  expect(parsed.hostname).not.toMatch(/(?:^|\.)(?:localhost|example\.com|example\.org|127\.0\.0\.1)$/i);
}

describe('D02.12–13 program directory, official URLs, and conservative cycle selection', () => {
  test('all program, career hub, and track URLs are valid official HTTPS destinations with no invented upcoming dates', () => {
    expect(new Set(PROGRAMS.map((p) => p.slug)).size).toBe(PROGRAMS.length);

    for (const p of PROGRAMS) {
      assertOfficialHttpsUrl(p.url);
      expect(CAREER_HUBS[p.hub]).toBeDefined();
      expect(getProgram(p.slug)).toBe(p);
      expect(p.stepDetails.length).toBeGreaterThanOrEqual(3);
      expect(p.stepDetails.length).toBeLessThanOrEqual(4);
      for (const step of p.stepDetails) {
        expect(step.label.trim().length).toBeGreaterThan(0);
        expect(step.detail.trim().length).toBeGreaterThan(0);
      }
      expect(p.resources.length).toBeGreaterThanOrEqual(1);

      const staticCopy = [
        p.overview,
        p.formatNote,
        ...p.preparation,
        ...p.stepDetails.map((s) => `${s.label} ${s.detail}`),
        ...p.resources.map((r) => `${r.label} ${r.note}`),
      ].join(' ');
      expect(staticCopy).not.toMatch(/\b202[5-9]\b/);

      for (const r of p.resources) {
        assertOfficialHttpsUrl(r.url);
      }
    }

    for (const hub of Object.values(CAREER_HUBS)) {
      for (const guide of hub.guides) {
        assertOfficialHttpsUrl(guide.url);
        expect(`${guide.title} ${guide.note}`).not.toMatch(/\b202[5-9]\b/);
      }
    }

    for (const tracks of Object.values(EXPERIENCE_TRACKS)) {
      for (const track of tracks) {
        assertOfficialHttpsUrl(track.portalUrl);
        expect(`${track.label} ${track.summary}`).not.toMatch(/\b202[5-9]\b/);
      }
    }

    expect(getProgram('not-a-program')).toBeUndefined();
    expect(getProgram('')).toBeUndefined();
  });

  test('selectProgramCycles matches verified open cycles across multiple programs with exact host and alias rules', () => {
    const gsoc = getProgram('gsoc')!;
    expect(selectProgramCycles(gsoc, [], NOW)).toEqual([]);
    expect(selectProgramCycles(gsoc, [makeVerifiedRecord()], NOW)).toHaveLength(1);
    expect(
      selectProgramCycles(gsoc, [makeVerifiedRecord({ title: 'GSoC' })], NOW)
    ).toHaveLength(1);
    expect(
      selectProgramCycles(gsoc, [makeVerifiedRecord({ title: 'GSoC: Contributor Window' })], NOW)
    ).toHaveLength(1);

    // www. normalization works cleanly on Outreachy and NATS
    const outreachy = getProgram('outreachy')!;
    expect(
      selectProgramCycles(
        outreachy,
        [
          makeVerifiedRecord({
            id: 'outreachy-cycle',
            slug: 'outreachy-cycle',
            title: 'Outreachy December Cohort',
            organization: 'Outreachy',
            category: 'Open source',
            officialUrl: 'https://outreachy.org/apply/',
          }),
        ],
        NOW
      )
    ).toHaveLength(1);

    const nats = getProgram('nats')!;
    expect(
      selectProgramCycles(
        nats,
        [
          makeVerifiedRecord({
            id: 'nats-cycle',
            slug: 'nats-cycle',
            title: 'NATS Graduate Apprenticeship 2026',
            organization: 'NATS',
            category: 'Apprenticeships',
            classification: 'Apprenticeship',
            officialUrl: 'https://www.nats.education.gov.in/announcements',
          }),
        ],
        NOW
      )
    ).toHaveLength(1);

    const naps = getProgram('naps')!;
    expect(
      selectProgramCycles(
        naps,
        [
          makeVerifiedRecord({
            id: 'naps-cycle',
            slug: 'naps-cycle',
            title: 'NAPS: Technician Trade Cohort',
            organization: 'NAPS',
            category: 'Apprenticeships',
            classification: 'Apprenticeship',
            officialUrl: 'https://apprenticeshipindia.gov.in/apprenticeship/opportunity',
          }),
        ],
        NOW
      )
    ).toHaveLength(1);

    const nsp = getProgram('national-scholarship-portal')!;
    expect(
      selectProgramCycles(
        nsp,
        [
          makeVerifiedRecord({
            id: 'nsp-cycle',
            slug: 'nsp-cycle',
            title: 'National Scholarship Portal Central Scheme',
            organization: 'Government of India',
            category: 'Scholarships',
            classification: 'Scholarship',
            officialUrl: 'https://scholarships.gov.in/All-Scholarships',
          }),
        ],
        NOW
      )
    ).toHaveLength(1);
  });

  test('selectProgramCycles rejects spoofing, false organization links, partial prefixes, unverified, demo, draft, wrong-hub, and expired records', () => {
    const gsoc = getProgram('gsoc')!;
    const nats = getProgram('nats')!;

    // Aggregator & spoofed hostnames & wrong Google subdomain (false org association)
    const badHostCases = [
      'https://aggregator.example.com/gsoc',
      'https://evil-summerofcode.withgoogle.com/2026',
      'https://summerofcode.withgoogle.com.evil.com/2026',
      'https://careers.google.com/jobs/gsoc',
      'http://summerofcode.withgoogle.com/programs/2026',
      'not-a-valid-url',
    ];
    for (const badUrl of badHostCases) {
      expect(
        selectProgramCycles(gsoc, [makeVerifiedRecord({ officialUrl: badUrl })], NOW)
      ).toEqual([]);
    }

    // Summary-only mention without explicit title prefix
    expect(
      selectProgramCycles(
        gsoc,
        [
          makeVerifiedRecord({
            title: 'Community Prep Workshop for Open Source',
            summary: 'Prepare for Google Summer of Code',
          }),
        ],
        NOW
      )
    ).toEqual([]);

    // Partial-word false alias prefix (must be exact, space, or colon boundary)
    expect(
      selectProgramCycles(
        gsoc,
        [makeVerifiedRecord({ title: 'GSoCker Community Meetup' })],
        NOW
      )
    ).toEqual([]);
    expect(
      selectProgramCycles(
        nats,
        [
          makeVerifiedRecord({
            title: 'NATSional Symposium',
            category: 'Apprenticeships',
            classification: 'Apprenticeship',
            officialUrl: 'https://nats.education.gov.in/symposium',
          }),
        ],
        NOW
      )
    ).toEqual([]);

    // Wrong hub category on official domain must not bleed into open-source program cycle
    expect(
      selectProgramCycles(
        gsoc,
        [
          makeVerifiedRecord({
            category: 'Full-Time Jobs',
            classification: 'Full-Time',
          }),
        ],
        NOW
      )
    ).toEqual([]);

    // Verification status, demo flag, draft status, and expired deadline checks
    expect(
      selectProgramCycles(
        gsoc,
        [makeVerifiedRecord({ verificationStatus: 'community_submitted' })],
        NOW
      )
    ).toEqual([]);
    expect(
      selectProgramCycles(
        gsoc,
        [makeVerifiedRecord({ verificationStatus: 'pending_review' })],
        NOW
      )
    ).toEqual([]);
    expect(
      selectProgramCycles(gsoc, [makeVerifiedRecord({ isDemoData: true })], NOW)
    ).toEqual([]);
    expect(
      selectProgramCycles(gsoc, [makeVerifiedRecord({ status: 'draft' })], NOW)
    ).toEqual([]);
    expect(
      selectProgramCycles(gsoc, [makeVerifiedRecord({ deadline: '2026-12-01' })], NOW)
    ).toEqual([]);
  });

  test('getEditorialProviders groups recurring program organizers cleanly without partner affiliation claims', () => {
    const providers = getEditorialProviders();
    expect(providers.length).toBeGreaterThanOrEqual(8);
    expect(providers.some((p) => p.name === 'Google')).toBe(true);
    expect(providers.some((p) => p.name === 'NATS')).toBe(true);
    expect(providers.some((p) => p.name === 'NAPS')).toBe(true);

    for (const provider of providers) {
      assertOfficialHttpsUrl(provider.primaryUrl);
      expect(provider.programs.length).toBeGreaterThanOrEqual(1);
      expect('isVerified' in provider).toBe(false);
    }
  });

  test('Directory CSS enforces reduced motion, scroll-driven reveal, dark mode scoping, and zero decorative green', () => {
    const css = fs.readFileSync(
      path.join(process.cwd(), 'components/career/Directory.module.css'),
      'utf8'
    );
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('@supports (animation-timeline: view())');
    expect(css).toContain(':global(.dark) .shell');
    expect(css).not.toMatch(/#(?:15803d|34d399|10b981|22c55e|16a34a)/i);
  });
});
