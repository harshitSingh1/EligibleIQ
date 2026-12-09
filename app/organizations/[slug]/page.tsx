import { Metadata } from 'next';
import {
  INITIAL_ORGANIZATION_ACCOUNTS,
  buildPublicOrganizationProfileView,
} from '@/lib/organizations/organization-engine';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import {
  buildOrganizationJsonLd,
  getAppBaseUrl,
} from '@/lib/seo/public-discovery-engine';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';
import { notFound } from 'next/navigation';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const org = INITIAL_ORGANIZATION_ACCOUNTS.find(
    (o) => o.slug === slug || o.id === slug
  );

  if (!org || org.organizationStatus === 'Suspended' || org.organizationStatus === 'Rejected') {
    return {
      title: 'Organization Not Found — EligibleIQ',
      description: 'The requested organization is not available.',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const baseUrl = getAppBaseUrl();
  const canonicalUrl = `${baseUrl}/organizations/${encodeURIComponent(org.slug)}`;
  const title = `${org.displayName} — Verified Opportunities & Profile | EligibleIQ`;
  const description = `${org.description.slice(0, 150)}... Explore verified opportunities from ${org.displayName} on EligibleIQ.`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: 'profile',
      siteName: 'EligibleIQ',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function PublicOrganizationProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const org = INITIAL_ORGANIZATION_ACCOUNTS.find(
    (o) => o.slug === slug || o.id === slug
  );

  if (!org) {
    notFound();
  }

  const liveCatalogue = await loadPublishedOpportunityCatalogue().catch(() => []);
  const publicView = buildPublicOrganizationProfileView({
    organization: org,
    allOpportunities: liveCatalogue,
  });

  const jsonLd = publicView ? buildOrganizationJsonLd(publicView) : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
      )}
      <OrganizationPortalWorkspace mode="public_profile" slug={slug} />
    </>
  );
}
