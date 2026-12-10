import React, { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';
import { loadPublicCampaignPage } from '@/lib/seo/public-organization-server';
import { configuredSiteOrigin } from '@/lib/seo/site-origin';

export const dynamic = 'force-dynamic';

const loadCampaignSafe = cache(loadPublicCampaignPage);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await loadCampaignSafe(slug);

  if (!resolved.available || !resolved.campaignView) {
    return {
      title: resolved.available
        ? 'Campaign Unavailable — EligibleIQ'
        : 'Campaign Directory Unavailable — EligibleIQ',
      description: 'The requested campaign page is not currently available.',
      robots: { index: false, follow: false },
    };
  }

  const { campaign } = resolved.campaignView;
  const origin = configuredSiteOrigin();
  const title = `${campaign.title} — ${campaign.organizationName} | EligibleIQ`;
  const description = campaign.description
    ? `${campaign.description.slice(0, 150)}...`
    : `Explore verified opportunities in ${campaign.title} on EligibleIQ.`;

  if (!origin) {
    return {
      title,
      description,
      robots: { index: false, follow: false },
    };
  }

  const canonicalUrl = `${origin}/campaigns/${encodeURIComponent(campaign.slug)}`;
  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: 'website',
      siteName: 'EligibleIQ',
    },
    robots: {
      index: true,
      follow: true,
    },
  };
}

export default async function PublicCampaignPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const resolved = await loadCampaignSafe(slug);

  if (resolved.available && !resolved.campaignView) {
    notFound();
  }

  return (
    <OrganizationPortalWorkspace
      mode="public_campaign"
      slug={slug}
      initialPublicCampaign={resolved.campaignView}
      publicDataUnavailable={!resolved.available}
    />
  );
}
