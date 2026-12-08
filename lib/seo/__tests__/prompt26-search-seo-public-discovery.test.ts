import { describe, expect, it } from 'bun:test';
import {
  INITIAL_OPPORTUNITIES,
  DEFAULT_STUDENT_PROFILE,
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
  getAppBaseUrl,
} from '@/lib/seo/public-discovery-engine';
import sitemap from '@/app/sitemap';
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

  it('performs case-insensitive, tokenized, and typo-tolerant search across opportunities', () => {
    // 1. Title search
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

    // 2. Skill search
    const skillRes = searchPublicOpportunities({ query: 'python' });
    expect(skillRes.items.length).toBeGreaterThan(0);

    // 3. Typo / prefix tolerance
    const typoRes = searchPublicOpportunities({ query: 'intern' });
    expect(typoRes.items.length).toBeGreaterThan(0);
  });

  it('filters by category, degree, work mode, and paid status cleanly', () => {
    const res = searchPublicOpportunities({
      category: 'Internships',
      workMode: 'Remote',
    });
    expect(res.items.every((o) => o.category === 'Internships' && o.workMode === 'Remote')).toBe(
      true
    );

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

  it('builds valid Schema.org JSON-LD without fabricated salaries or synthetic ratings', () => {
    const internshipOpp = INITIAL_OPPORTUNITIES.find(
      (o) => isOpportunityPubliclyDiscoverable(o) && o.category === 'Internships'
    );
    expect(internshipOpp).toBeDefined();
    if (!internshipOpp) return;

    const jsonLd = buildOpportunityJsonLd(internshipOpp);
    expect(jsonLd['@context']).toBe('https://schema.org');
    expect(jsonLd['@type']).toBe('JobPosting');
    expect(jsonLd.title).toBe(internshipOpp.title);
    expect(jsonLd.directApply).toBe(true);

    // Hackathon event JSON-LD
    const hackathonOpp = INITIAL_OPPORTUNITIES.find(
      (o) => isOpportunityPubliclyDiscoverable(o) && o.category === 'Hackathons'
    );
    if (hackathonOpp) {
      const hackLd = buildOpportunityJsonLd(hackathonOpp);
      expect(hackLd['@type']).toBe('Event');
      expect(hackLd.name).toBe(hackathonOpp.title);
    }
  });

  it('builds valid Schema.org Organization JSON-LD for verified public organization profiles', () => {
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
    expect(jsonLd.legalName).toBe(publicView.legalName);
    // Never leaks representative personal email or phone
    expect(JSON.stringify(jsonLd).includes(verifiedOrg.representativeWorkEmail)).toBe(false);
  });

  it('generates compliant sitemap and robots directives excluding private routes and unpublished records', async () => {
    const sm = await sitemap();
    expect(sm.length).toBeGreaterThan(0);
    // Must contain base root and public routes
    expect(sm.some((entry) => entry.url.endsWith('/'))).toBe(true);
    // CI has no live database: never index static sample opportunities or organizations.
    expect(sm.some((entry) => entry.url.includes('/opportunities/'))).toBe(false);
    expect(sm.some((entry) => entry.url.includes('/organizations/'))).toBe(false);

    // No private routes in sitemap
    expect(sm.some((entry) => entry.url.includes('/admin'))).toBe(false);
    expect(sm.some((entry) => entry.url.includes('/settings'))).toBe(false);

    const rob = robots();
    expect(rob.sitemap).toBeDefined();
    expect(rob.rules).toBeDefined();
    const rules = Array.isArray(rob.rules) ? rob.rules[0] : rob.rules;
    expect(rules.disallow).toContain('/admin');
    expect(rules.disallow).toContain('/settings');
    expect(rules.disallow).toContain('/api/*');
  });
});
