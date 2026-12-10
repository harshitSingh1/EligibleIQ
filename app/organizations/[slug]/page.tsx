import { Metadata } from 'next';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';
import { buildOrganizationJsonLd } from '@/lib/seo/public-discovery-engine';
import { loadPublicOrganizationProfile } from '@/lib/seo/public-organization-server';
import { configuredSiteOrigin } from '@/lib/seo/site-origin';

export const dynamic = 'force-dynamic';

const loadOrganizationSafe = cache(async (slug: string) => {
  try {
    const profile = await loadPublicOrganizationProfile(slug);
    return { available: true as const, profile };
  } catch {
    return { available: false as const, profile: null };
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await loadOrganizationSafe(slug);

  if (!resolved.available || !resolved.profile) {
    return {
      title: resolved.available
        ? 'Organization Not Found — EligibleIQ'
        : 'Organization Directory Unavailable — EligibleIQ',
      description: resolved.available
        ? 'The requested organization is not available.'
        : 'The verified organization directory is temporarily unavailable.',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const org = resolved.profile;
  const baseUrl = configuredSiteOrigin();
  const title = `${org.displayName} — Verified Opportunities & Profile | EligibleIQ`;
  const description = org.description
    ? `${org.description.slice(0, 150)}... Explore verified opportunities from ${org.displayName} on EligibleIQ.`
    : `Explore verified student opportunities from ${org.displayName} on EligibleIQ.`;

  if (!baseUrl) {
    return {
      title,
      description,
      robots: { index: false, follow: false },
    };
  }

  const canonicalUrl = `${baseUrl}/organizations/${encodeURIComponent(org.slug)}`;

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
      index: Boolean(org.isVerified),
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
  const resolved = await loadOrganizationSafe(slug);

  if (resolved.available && !resolved.profile) {
    notFound();
  }

  const origin = configuredSiteOrigin();
  const jsonLd =
    origin && resolved.profile && resolved.profile.isVerified
      ? buildOrganizationJsonLd(resolved.profile)
      : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c'),
          }}
        />
      )}
      <OrganizationPortalWorkspace
        mode="public_profile"
        slug={slug}
        initialPublicProfile={resolved.profile}
        publicDataUnavailable={!resolved.available}
      />
    </>
  );
}
