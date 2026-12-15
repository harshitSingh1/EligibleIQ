import { MetadataRoute } from 'next';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import { isOpportunityPubliclyDiscoverable } from '@/lib/seo/public-discovery-engine';
import { configuredSiteOrigin } from '@/lib/seo/site-origin';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';

export const dynamic = 'force-dynamic';

export function filterIndexableOpportunities<T extends Parameters<typeof isOpportunityPubliclyDiscoverable>[0]>(
  catalogue: T[]
): T[] {
  return catalogue.filter((opp) => {
    if (!isOpportunityPubliclyDiscoverable(opp)) return false;
    const deadlineIntelligence = evaluateCanonicalDeadlineIntelligence({
      opportunity: opp,
    });
    return deadlineIntelligence.isApplicationsOpen && !deadlineIntelligence.hasUncertainty;
  });
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = configuredSiteOrigin();
  if (!baseUrl) return [];

  // 1. Static high-value discovery routes
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      changeFrequency: 'hourly',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/organizations`,
      changeFrequency: 'daily',
      priority: 0.8,
    },
  ];

  for (const path of ['/about', '/trust', '/help', '/programs', '/institutions', '/career-pathways']) {
    staticRoutes.push({ url: `${baseUrl}${path}`, changeFrequency: 'weekly', priority: 0.6 });
  }

  // 2. Published, open, and deadline-verified opportunities only
  const catalogue = await loadPublishedOpportunityCatalogue({
    strictVerifiedOnly: true,
    excludeExpired: true,
  }).catch(() => []);
  const opportunityRoutes: MetadataRoute.Sitemap = filterIndexableOpportunities(
    catalogue
  ).map((opp) => ({
    url: `${baseUrl}/opportunities/${encodeURIComponent(opp.slug || opp.id)}`,
    ...(opp.lastVerifiedAt && Number.isFinite(Date.parse(opp.lastVerifiedAt))
      ? { lastModified: new Date(opp.lastVerifiedAt) }
      : {}),
    changeFrequency: 'daily',
    priority: 0.9,
  }));

  return [...staticRoutes, ...opportunityRoutes];
}
