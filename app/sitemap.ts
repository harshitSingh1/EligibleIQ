import { MetadataRoute } from 'next';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import {
  getAppBaseUrl,
  isOpportunityPubliclyDiscoverable,
} from '@/lib/seo/public-discovery-engine';

export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getAppBaseUrl();
  const now = new Date();

  // 1. Static high-value discovery routes
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      lastModified: now,
      changeFrequency: 'hourly',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/organizations`,
      lastModified: now,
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
    lastModified: opp.lastVerifiedAt ? new Date(opp.lastVerifiedAt) : now,
    changeFrequency: 'daily',
    priority: 0.9,
  }));

  // Organization fixtures are not evidence of a live public profile.
  return [...staticRoutes, ...opportunityRoutes];
}
