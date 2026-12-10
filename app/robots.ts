import type { MetadataRoute } from 'next';
import { configuredSiteOrigin } from '@/lib/seo/site-origin';

export default function robots(): MetadataRoute.Robots {
  const origin = configuredSiteOrigin();
  if (!origin) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/organization/', '/organization$', '/settings', '/api/', '/auth/', '/organizations/register', '/organizations/onboarding'],
    },
    sitemap: origin + '/sitemap.xml',
  };
}
