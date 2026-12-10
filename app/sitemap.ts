import { MetadataRoute } from 'next';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import {
  isOpportunityPubliclyDiscoverable,
} from '@/lib/seo/public-discovery-engine';

import { configuredSiteOrigin } from '@/lib/seo/site-origin';

export const dynamic = 'force-dynamic';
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

  // 2. Published opportunities only (strictly excludes drafts, rejected, archived, demo fixtures)
  const catalogue = await loadPublishedOpportunityCatalogue().catch(() => []);
  const opportunityRoutes: MetadataRoute.Sitemap = catalogue.filter(
    isOpportunityPubliclyDiscoverable
  ).map((opp) => ({
    url: `${baseUrl}/opportunities/${encodeURIComponent(opp.slug || opp.id)}`,
    ...(opp.lastVerifiedAt && Number.isFinite(Date.parse(opp.lastVerifiedAt)) ? { lastModified: new Date(opp.lastVerifiedAt) } : {}),
    changeFrequency: 'daily',
    priority: 0.9,
  }));

  // Organization fixtures are not evidence of a live public profile.
  return [...staticRoutes, ...opportunityRoutes];
}
