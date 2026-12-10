import React from 'react';
import type { Metadata } from 'next';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';
import { loadPublicOrganizationsDirectory } from '@/lib/seo/public-organization-server';
import { configuredSiteOrigin } from '@/lib/seo/site-origin';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const origin = configuredSiteOrigin();
  const title = 'Verified Partner Organizations & Recruitment Portal | EligibleIQ';
  const description =
    'Explore verified employers, universities, and research institutions publishing student opportunities on EligibleIQ.';

  return {
    title,
    description,
    ...(origin
      ? {
          alternates: { canonical: `${origin}/organizations` },
          openGraph: {
            title,
            description,
            url: `${origin}/organizations`,
            type: 'website',
            siteName: 'EligibleIQ',
          },
        }
      : {}),
    robots: {
      index: Boolean(origin),
      follow: Boolean(origin),
    },
  };
}

export default async function OrganizationsLandingPage() {
  const directory = await loadPublicOrganizationsDirectory();

  return (
    <OrganizationPortalWorkspace
      mode="landing"
      initialPublicDirectory={{
        organizations: directory.organizations,
        campaigns: directory.campaigns,
      }}
      publicDataUnavailable={!directory.available}
    />
  );
}
