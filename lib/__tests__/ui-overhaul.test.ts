import { describe, expect, it } from 'bun:test';
import {
  selectCuratedHomepageOpportunities,
  derivePillarOpportunityCounts,
} from '@/components/EligibleIQHomepage';
import {
  INITIAL_OPPORTUNITIES,
  OpportunityRecord,
} from '@/lib/opportunities-data';
import { CATEGORY_PILLARS } from '@/lib/discovery/category-config';
import fs from 'node:fs';
import path from 'node:path';

describe('MaukaLoop UI Overhaul — Homepage Data Integrity & Navigation Rules', () => {
  it('selectCuratedHomepageOpportunities returns only published, non-demo opportunities with official URLs', () => {
    const syntheticDemoOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'demo-synthetic-999',
      title: 'Synthetic Demo Internship',
      isDemoData: true,
      status: 'published',
    };

    const unpublishedOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'unpub-999',
      title: 'Unpublished Pending Opportunity',
      status: 'pending_review',
      isDemoData: false,
    };

    const mixedPool = [
      syntheticDemoOpp,
      unpublishedOpp,
      ...INITIAL_OPPORTUNITIES,
    ];

    const curated = selectCuratedHomepageOpportunities(mixedPool, 4);
    expect(curated.length).toBe(4);

    for (const opp of curated) {
      expect(opp.status).toBe('published');
      expect(Boolean(opp.isDemoData)).toBe(false);
      expect(opp.officialUrl.startsWith('http')).toBe(true);
      expect(opp.id).not.toBe('demo-synthetic-999');
      expect(opp.id).not.toBe('unpub-999');
    }
  });

  it('derivePillarOpportunityCounts computes real active counts across all 5 canonical category pillars and excludes demo records', () => {
    const syntheticDemoOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'demo-synthetic-pillar',
      isDemoData: true,
      status: 'published',
    };

    const baseCounts = derivePillarOpportunityCounts(INITIAL_OPPORTUNITIES);
    const withDemoCounts = derivePillarOpportunityCounts([
      ...INITIAL_OPPORTUNITIES,
      syntheticDemoOpp,
    ]);

    expect(withDemoCounts).toEqual(baseCounts);

    for (const pillar of CATEGORY_PILLARS) {
      if (pillar.id === 'all') continue;
      expect(typeof baseCounts[pillar.id]).toBe('number');
      expect(baseCounts[pillar.id]).toBeGreaterThan(0);
    }
  });

  it('AuthenticationModal UI removes Mobile OTP login completely while retaining Google, Email/Password, and Guest browsing', () => {
    const modalSource = fs.readFileSync(
      path.join(process.cwd(), 'components/AuthenticationModal.tsx'),
      'utf8'
    );

    expect(modalSource).toContain('Welcome to EligibleIQ');
    expect(modalSource).toContain('Continue with Google');
    expect(modalSource).toContain('Continue with email');
    expect(modalSource).toContain('Continue browsing without signing in');

    expect(modalSource).not.toContain('Mobile OTP');
    expect(modalSource).not.toContain('Send 6-Digit OTP');
    expect(modalSource).not.toContain('Change mobile number');
    expect(modalSource).not.toContain('recaptcha-container');
  });

  it('OpportunityRadarApp defaults to the Homepage at / and returns to / via the MaukaLoop logo without a separate Home nav button', () => {
    const appSource = fs.readFileSync(
      path.join(process.cwd(), 'components/OpportunityRadarApp.tsx'),
      'utf8'
    );

    expect(appSource).toContain("useState<NavTab>('home')");
    expect(appSource).toContain('aria-label="EligibleIQ — Return to Homepage"');
    expect(appSource).toContain('<EligibleIQHomepage');
    expect(appSource).not.toContain("{ id: 'home', label: 'Home' }");
  });
});
