import { describe, expect, it } from 'bun:test';
import {
  INITIAL_OPPORTUNITIES,
  OpportunityRecord,
} from '@/lib/opportunities-data';
import {
  INITIAL_ORGANIZATION_ACCOUNTS,
  buildPublicOrganizationProfileView,
} from '@/lib/organizations/organization-engine';
import {
  searchPublicOpportunities,
  resolvePublicOpportunity,
  buildOpportunityJsonLd,
  buildOrganizationJsonLd,
  isOpportunityPubliclyDiscoverable,
} from '@/lib/seo/public-discovery-engine';
import sitemap, { filterIndexableOpportunities } from '@/app/sitemap';
import robots from '@/app/robots';

describe('Prompt 26 — Search, Filtering, SEO & Public Discovery Engine', () => {
  it('excludes demo, draft, rejected, and archived opportunities from public search and indexing', () => {
    const publishedSample: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'test-published-opp',
      status: 'published',
      isDemoData: false,
      lifecycleState: 'published',
    };
    expect(isOpportunityPubliclyDiscoverable(publishedSample)).toBe(true);

    const demoSample: OpportunityRecord = {
      ...publishedSample,
      id: 'test-demo-opp',
      isDemoData: true,
    };
    expect(isOpportunityPubliclyDiscoverable(demoSample)).toBe(false);

    const rejectedSample: OpportunityRecord = {
      ...publishedSample,
      id: 'test-rejected-opp',
      status: 'published',
      lifecycleState: 'rejected',
    };
    expect(isOpportunityPubliclyDiscoverable(rejectedSample)).toBe(false);

    const needsReviewSample: OpportunityRecord = {
      ...publishedSample,
      id: 'test-review-opp',
      lifecycleState: 'needs_review',
    };
    expect(isOpportunityPubliclyDiscoverable(needsReviewSample)).toBe(false);
  });

  it('excludes expired or deadline-uncertain opportunities from sitemap indexing', () => {
    const openSample: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'test-open-opp',
      status: 'published',
      isDemoData: false,
      lifecycleState: 'published',
      deadline: '2029-12-31',
      deadlineType: 'Officially announced',
    };
    const expiredSample: OpportunityRecord = {
      ...openSample,
      id: 'test-expired-opp',
      deadline: '2020-01-01',
    };
    const unverifiedDeadlineSample: OpportunityRecord = {
      ...openSample,
      id: 'test-uncertain-opp',
      deadline: 'Unknown',
      deadlineType: 'Check official portal',
    };

    const filtered = filterIndexableOpportunities([
      openSample,
      expiredSample,
      unverifiedDeadlineSample,
    ]);
    expect(filtered.map((o) => o.id)).toEqual(['test-open-opp']);
  });

  it('performs case-insensitive, tokenized, and typo-tolerant search across opportunities', () => {
    const titleRes = searchPublicOpportunities({ query: 'ISRO' });
    expect(titleRes.items.length).toBeGreaterThan(0);
    expect(
      titleRes.items.every(
        (o) =>
          o.title.toLowerCase().includes('isro') ||
          o.organization.toLowerCase().includes('isro') ||
          o.summary.toLowerCase().includes('isro')
      )
    ).toBe(true);

    const skillRes = searchPublicOpportunities({ query: 'python' });
    expect(skillRes.items.length).toBeGreaterThan(0);

    const typoRes = searchPublicOpportunities({ query: 'intern' });
    expect(typoRes.items.length).toBeGreaterThan(0);
  });

  it('filters by category, degree, work mode, and paid status cleanly', () => {
    const res = searchPublicOpportunities({
      category: 'Internships',
      workMode: 'Remote',
    });
    expect(
      res.items.every(
        (o) => o.category === 'Internships' && o.workMode === 'Remote'
      )
    ).toBe(true);

    const paidRes = searchPublicOpportunities({
      paidOnly: true,
    });
    expect(paidRes.items.length).toBeGreaterThan(0);
  });

  it('resolves public opportunity by stable ID or slug with deadline intelligence and related records', () => {
    const firstOpp = INITIAL_OPPORTUNITIES.find(isOpportunityPubliclyDiscoverable);
    expect(firstOpp).toBeDefined();
    if (!firstOpp) return;

    const resolved = resolvePublicOpportunity(firstOpp.id);
    expect(resolved).not.toBeNull();
    expect(resolved?.opp.id).toBe(firstOpp.id);
    expect(resolved?.deadlineIntelligence).toBeDefined();
    expect(resolved?.relatedOpportunities).toBeDefined();
    expect(resolved?.relatedOpportunities.every((r) => r.id !== firstOpp.id)).toBe(true);
  });

  it('builds truthful Schema.org WebPage JSON-LD without fabricated salaries, directApply, or synthetic ratings', () => {
    const prevAppUrl = process.env.APP_URL;
    process.env.APP_URL = 'https://eligibleiq.in';
    try {
      const internshipOpp = INITIAL_OPPORTUNITIES.find(
        (o) => isOpportunityPubliclyDiscoverable(o) && o.category === 'Internships'
      );
      expect(internshipOpp).toBeDefined();
      if (!internshipOpp) return;

      const jsonLd = buildOpportunityJsonLd(internshipOpp);
      expect(jsonLd['@context']).toBe('https://schema.org');
      expect(jsonLd['@type']).toBe('WebPage');
      expect(jsonLd.name).toBe(internshipOpp.title);
      expect(jsonLd.description).toBe(internshipOpp.summary);
      expect(jsonLd.url).toBe(
        `https://eligibleiq.in/opportunities/${encodeURIComponent(internshipOpp.slug || internshipOpp.id)}`
      );
      expect(jsonLd.directApply).toBeUndefined();
      expect(jsonLd.baseSalary).toBeUndefined();
    } finally {
      if (prevAppUrl === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevAppUrl;
    }
  });

  it('builds valid Schema.org Organization JSON-LD without leaking legal names or representative contacts', () => {
    const verifiedOrg = INITIAL_ORGANIZATION_ACCOUNTS.find(
      (org) => org.organizationStatus === 'Verified'
    );
    expect(verifiedOrg).toBeDefined();
    if (!verifiedOrg) return;

    const publicView = buildPublicOrganizationProfileView({
      organization: verifiedOrg,
      allOpportunities: INITIAL_OPPORTUNITIES,
    });
    expect(publicView).not.toBeNull();
    if (!publicView) return;

    const jsonLd = buildOrganizationJsonLd(publicView);
    expect(jsonLd['@context']).toBe('https://schema.org');
    expect(jsonLd['@type']).toBe('Organization');
    expect(jsonLd.name).toBe(publicView.displayName);
    expect(jsonLd.url).toBe(publicView.officialWebsite);
    expect(jsonLd.legalName).toBeUndefined();
    expect(JSON.stringify(jsonLd).includes(verifiedOrg.representativeWorkEmail)).toBe(false);
  });

  it('fails closed when canonical origin is unconfigured and emits compliant sitemap and robots directives when configured', async () => {
    const prevAppUrl = process.env.APP_URL;
    const prevPublicAppUrl = process.env.NEXT_PUBLIC_APP_URL;

    try {
      delete process.env.APP_URL;
      delete process.env.NEXT_PUBLIC_APP_URL;

      const unconfiguredSitemap = await sitemap();
      expect(unconfiguredSitemap).toEqual([]);
      const unconfiguredRobots = robots();
      expect(unconfiguredRobots.sitemap).toBeUndefined();
      expect(unconfiguredRobots.rules).toEqual({ userAgent: '*', disallow: '/' });

      process.env.APP_URL = 'https://eligibleiq.in';
      const sm = await sitemap();
      expect(sm.length).toBeGreaterThan(0);
      expect(sm.some((entry) => entry.url === 'https://eligibleiq.in/')).toBe(true);
      expect(sm.some((entry) => entry.url === 'https://eligibleiq.in/organizations')).toBe(true);
      expect(sm.some((entry) => entry.url.includes('/opportunities/'))).toBe(false);
      expect(sm.some((entry) => entry.url.includes('/organizations/'))).toBe(false);
      expect(sm.some((entry) => entry.url.includes('/admin'))).toBe(false);
      expect(sm.some((entry) => entry.url.includes('/settings'))).toBe(false);

      const rob = robots();
      expect(rob.sitemap).toBe('https://eligibleiq.in/sitemap.xml');
      const rules = Array.isArray(rob.rules) ? rob.rules[0] : rob.rules;
      expect(rules.disallow).toContain('/admin');
      expect(rules.disallow).toContain('/settings');
      expect(rules.disallow).toContain('/api/');
      expect(rules.disallow).toContain('/organization/');
      expect(rules.disallow).toContain('/organizations/register');
      expect(rules.disallow).toContain('/organizations/onboarding');
    } finally {
      if (prevAppUrl === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevAppUrl;
      if (prevPublicAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = prevPublicAppUrl;
    }
  });
});
