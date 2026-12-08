import { MetadataRoute } from 'next';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import { INITIAL_ORGANIZATION_ACCOUNTS } from '@/lib/organizations/organization-engine';
import {
  getAppBaseUrl,
  isOpportunityPubliclyDiscoverable,
} from '@/lib/seo/public-discovery-engine';

export default function sitemap(): MetadataRoute.Sitemap {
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
  const opportunityRoutes: MetadataRoute.Sitemap = INITIAL_OPPORTUNITIES.filter(
    isOpportunityPubliclyDiscoverable
  ).map((opp) => ({
    url: `${baseUrl}/opportunities/${encodeURIComponent(opp.slug || opp.id)}`,
    lastModified: opp.lastVerifiedAt ? new Date(opp.lastVerifiedAt) : now,
    changeFrequency: 'daily',
    priority: 0.9,
  }));

  // 3. Verified active organizations only
  const organizationRoutes: MetadataRoute.Sitemap = INITIAL_ORGANIZATION_ACCOUNTS.filter(
    (org) => org.organizationStatus === 'Verified'
  ).map((org) => ({
    url: `${baseUrl}/organizations/${encodeURIComponent(org.slug)}`,
    lastModified: now,
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  return [...staticRoutes, ...opportunityRoutes, ...organizationRoutes];
}
