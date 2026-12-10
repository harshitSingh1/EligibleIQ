import { Metadata } from 'next';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import { cache } from 'react';
import {
  resolvePublicOpportunity,
  buildOpportunityJsonLd,
} from '@/lib/seo/public-discovery-engine';
import { PublicOpportunityDetailClient } from './PublicOpportunityDetailClient';
import { configuredSiteOrigin } from '@/lib/seo/site-origin';
import {
  loadPublicOrganizationForOpportunity,
} from '@/lib/seo/public-organization-server';
import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';
const loadCatalogue = cache(loadPublishedOpportunityCatalogue);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const resolved = resolvePublicOpportunity(id, await loadCatalogue());

  if (!resolved) {
    return {
      title: 'Opportunity Not Found — EligibleIQ',
      description: 'The requested opportunity could not be found or is no longer published.',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const { opp, deadlineIntelligence } = resolved;
  const baseUrl = configuredSiteOrigin();
  if (!baseUrl) return { title: opp.title + ' | EligibleIQ', robots: { index: false, follow: false } };
  const canonicalUrl = `${baseUrl}/opportunities/${encodeURIComponent(opp.slug || opp.id)}`;
  const title = `${opp.title} at ${opp.organization} — EligibleIQ`;
  const description = `${opp.summary.slice(0, 150)}... Deadline: ${opp.deadline}.`;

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
      type: 'article',
      siteName: 'EligibleIQ',
      publishedTime: opp.firstDiscoveredAt,
      modifiedTime: opp.lastVerifiedAt || opp.lastChecked,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
    robots: {
      index: deadlineIntelligence.isApplicationsOpen && !deadlineIntelligence.hasUncertainty,
      follow: true,
    },
  };
}

export default async function PublicOpportunityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const resolved = resolvePublicOpportunity(id, await loadCatalogue());

  if (!resolved) {
    notFound();
  }

  const [jsonLd, authoritativeOrgProfile] = await Promise.all([
    Promise.resolve(
      configuredSiteOrigin() &&
        resolved.deadlineIntelligence.isApplicationsOpen &&
        !resolved.deadlineIntelligence.hasUncertainty
        ? buildOpportunityJsonLd(resolved.opp)
        : null
    ),
    loadPublicOrganizationForOpportunity(resolved.opp).catch(() => null),
  ]);

  return (
    <>
      {jsonLd && <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />}
      <PublicOpportunityDetailClient
        opportunity={resolved.opp}
        deadlineIntelligence={resolved.deadlineIntelligence}
        relatedOpportunities={resolved.relatedOpportunities}
        organizationProfile={authoritativeOrgProfile}
      />
    </>
  );
}
