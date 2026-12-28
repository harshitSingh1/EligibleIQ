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

    const curated = selectCuratedHomepageOpportunities(mixedPool, 4, '2026-11-01');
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

  it('AuthenticationModal UI removes Mobile OTP login completely while retaining Google, passwordless email, and Guest browsing', () => {
    const modalSource = fs.readFileSync(
      path.join(process.cwd(), 'components/AuthenticationModal.tsx'),
      'utf8'
    );

    expect(modalSource).toContain("const signup = initialMode === 'signup'");
    expect(modalSource).toContain("action:signup?'signup':'login'");
    expect(modalSource).toContain('signup && <label');
    expect(modalSource).toContain('signup ? <>Create <em>account.');
    expect(modalSource).toContain('Open the email link on this device or enter your 6-digit code below.');
    expect(modalSource).toContain('autoComplete="one-time-code"');
    expect(modalSource).not.toContain('Have a 6-digit code?');
    expect(modalSource).not.toContain('Send verification link &amp; code');
    expect(modalSource).toContain('Continue with Google');
    expect(modalSource).toContain('Continue with email');
    expect(modalSource).not.toContain('Continue browsing without signing in');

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

    expect(appSource).toContain("initialTab = 'home'");
    expect(appSource).toContain("useState<NavTab>(initialTab === 'dashboard' ? 'dashboard' : 'home')");
    const nav=fs.readFileSync(path.join(process.cwd(),'components/SiteNavigation.tsx'),'utf8');
    const primary=nav.split('const primary=')[1].split(';')[0];
    expect(primary).toContain("['Smart Apply','/smart-apply']");
    expect(primary).not.toMatch(/Dashboard|Tracker/);
    expect(nav).toContain("['Tracker','/?tab=tracker']");
    const page=fs.readFileSync(path.join(process.cwd(),'app/smart-apply/page.tsx'),'utf8');
    expect(page).toContain('<OpportunityRadarApp initialTab="dashboard"');
    const list=fs.readFileSync(path.join(process.cwd(),'components/StudentDashboardWorkspace.tsx'),'utf8');
    for(const action of ['Check details','Prepare application','Advanced filters','Closing in 7 days','Eligible only','Best fit first']) expect(list).toContain(action);
    expect(fs.readFileSync(path.join(process.cwd(),'components/SiteNavigation.tsx'),'utf8')).toContain('aria-label="EligibleIQ - Return to Homepage"');
    expect(appSource).toContain('<EligibleIQHomepage');
    expect(appSource).not.toContain("{ id: 'home', label: 'Home' }");
  });

  it('Phase 02 Opportunity Universe homepage includes dimensional category SVG artwork, truthful catalogue states, branch selection in eligibility demo, and illustrative changed-deadline state', () => {
    const homeSource = fs.readFileSync(
      path.join(process.cwd(), 'components/EligibleIQHomepage.tsx'),
      'utf8'
    );
    const cssSource = fs.readFileSync(
      path.join(process.cwd(), 'app/globals.css'),
      'utf8'
    );

    // 1. Original dimensional SVG geometry for all 5 category pillars instead of generic category icons
    expect(homeSource).toContain('CategoryDimensionalArt');
    expect(homeSource).toContain('uh-dim-svg');
    expect(homeSource).not.toContain('Briefcase');
    expect(homeSource).not.toContain('GraduationCap');
    expect(homeSource).not.toContain('FlaskConical');

    // 2. Truthful catalogue loading, unavailable, empty, and live states
    expect(homeSource).toContain('data-testid="homepage-catalogue-live-list"');
    expect(homeSource).toContain('testId="homepage-catalogue-loading"');
    expect(homeSource).toContain('testId="homepage-catalogue-unavailable"');
    expect(homeSource).toContain('testId="homepage-catalogue-empty"');

    // 3. Branch selection in illustrative eligibility demo
    expect(homeSource).toContain('Select branch');
    expect(homeSource).toContain('Computer Science / ECE / EE');
    expect(homeSource).toContain('Mechanical / Civil / Chemical');
    expect(homeSource).toContain('Other branch');

    // 4. Illustrative changed-deadline state in deadline narrative
    expect(homeSource).toContain('Deadline changed (illustrative)');
    expect(homeSource).toContain(
      'data-testid="illustrative-changed-deadline-state"'
    );

    // 5. No em dashes in homepage source and Opportunity Universe palette in globals.css
    expect(homeSource).not.toContain('—');
    expect(cssSource).toContain('.universe-home');
    expect(cssSource).toContain('.eiq-home-shell');
  });
});

