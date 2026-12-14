import { Metadata } from 'next';
import {
  CatalogueServiceError,
  checkPublicOpportunityStatus,
  loadPublishedOpportunityCatalogue,
} from '@/lib/catalogue/server';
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
import ExperienceState from '@/components/ExperienceState';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';
const loadCatalogueSafe = cache(async () => {
  try {
    const items = await loadPublishedOpportunityCatalogue();
    return { ok: true as const, items };
  } catch (err) {
    const isUnavailable =
      err instanceof CatalogueServiceError ||
      (err instanceof Error && /unavailable|unconfigured/i.test(err.message));
    return {
      ok: false as const,
      kind: isUnavailable ? ('unavailable' as const) : ('error' as const),
    };
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const catalogueRes = await loadCatalogueSafe();
  if (!catalogueRes.ok) {
    return {
      title: 'Opportunity Catalogue Temporarily Unavailable | EligibleIQ',
      description: 'Opportunity details cannot be loaded right now.',
      robots: { index: false, follow: false },
    };
  }

  const resolved = resolvePublicOpportunity(id, catalogueRes.items);

  if (!resolved) {
    const expiredCheck = await checkPublicOpportunityStatus(id).catch(() => ({
      state: 'not_found' as const,
    }));
    if (expiredCheck.state === 'expired') {
      return {
        title: `${expiredCheck.title ? `${expiredCheck.title} (Closed)` : 'Opportunity Closed'} | EligibleIQ`,
        description:
          'Applications for this opportunity have closed or the listing has expired. Explore active opportunities on EligibleIQ.',
        robots: { index: false, follow: true },
      };
    }
    return {
      title: 'Opportunity Unavailable | EligibleIQ',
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
  const title = `${opp.title} at ${opp.organization} | EligibleIQ`;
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
  const catalogueRes = await loadCatalogueSafe();

  if (!catalogueRes.ok) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--eiq-canvas)] text-[var(--eiq-ink)]">
        <header className="eiq-glass-nav sticky top-0 z-30">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
            <Link href="/">
              <BrandLogo size="sm" showWordmark={true} />
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center px-4">
          <ExperienceState
            kind={catalogueRes.kind}
            headingLevel="h1"
            focusOnMount={true}
            eyebrow="Storage unavailable"
            title="Opportunity catalogue temporarily unavailable"
            description="Authoritative catalogue storage could not be reached right now, so listing availability cannot be confirmed. Please try again in a moment."
            actionHref={`/opportunities/${encodeURIComponent(id)}`}
            actionLabel="Retry listing"
            secondaryActionHref="/?tab=discover"
            secondaryActionLabel="Open Discover"
          />
        </main>
        <PublicSiteFooter />
      </div>
    );
  }

  const resolved = resolvePublicOpportunity(id, catalogueRes.items);

  if (!resolved) {
    const expiredCheck = await checkPublicOpportunityStatus(id).catch(() => ({
      state: 'not_found' as const,
      title: undefined,
      organization: undefined,
      category: undefined,
    }));

    if (expiredCheck.state === 'expired') {
      const discoverHref = expiredCheck.category
        ? `/?tab=discover&category=${encodeURIComponent(expiredCheck.category)}`
        : '/?tab=discover';
      return (
        <div className="min-h-screen flex flex-col bg-[var(--eiq-canvas)] text-[var(--eiq-ink)]">
          <header className="eiq-glass-nav sticky top-0 z-30">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
              <Link href="/">
                <BrandLogo size="sm" showWordmark={true} />
              </Link>
              <ThemeToggle />
            </div>
          </header>
          <main className="flex-1 flex items-center justify-center px-4">
            <ExperienceState
              kind="expired"
              headingLevel="h1"
              focusOnMount={true}
              eyebrow="Listing closed"
              title={
                expiredCheck.title
                  ? `${expiredCheck.title} has expired`
                  : 'This opportunity has closed or expired'
              }
              description={
                expiredCheck.organization
                  ? `This listing from ${expiredCheck.organization} is no longer accepting applications or has been archived from active discovery.`
                  : 'The deadline for this listing has passed or the cycle was closed by the organizer. Explore active verified opportunities below.'
              }
              actionHref={discoverHref}
              actionLabel={
                expiredCheck.category
                  ? `Browse active ${expiredCheck.category}`
                  : 'Explore active opportunities'
              }
              secondaryActionHref="/programs"
              secondaryActionLabel="Browse recurring programs"
            />
          </main>
          <PublicSiteFooter />
        </div>
      );
    }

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
