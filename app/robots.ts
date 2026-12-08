import { MetadataRoute } from 'next';
import { getAppBaseUrl } from '@/lib/seo/public-discovery-engine';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getAppBaseUrl();

  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/opportunities/*',
          '/organizations',
          '/organizations/*',
          '/campaigns/*',
        ],
        disallow: [
          '/admin',
          '/admin/*',
          '/organization',
          '/organization/*',
          '/settings',
          '/api/*',
          '/auth/*',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
