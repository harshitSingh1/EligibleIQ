import React from 'react';
import type { Metadata } from 'next';
import {
  OrganizationDashboardTab,
  OrganizationPortalWorkspace,
} from '@/components/OrganizationPortalWorkspace';

export const metadata: Metadata = {
  title: 'Organization Dashboard | EligibleIQ',
  description: 'Private organization workspace for managing submissions, campaigns, and team access.',
  robots: {
    index: false,
    follow: false,
  },
};

function resolveOrganizationTabFromSlug(
  slug: string[]
): OrganizationDashboardTab {
  const joined = slug.map((s) => s.toLowerCase()).join('/');
  if (joined === 'opportunities/new') return 'create_opportunity';
  if (joined.startsWith('opportunities')) return 'opportunities';
  if (joined.startsWith('submissions')) return 'submissions';
  if (joined.startsWith('campaigns')) return 'campaigns';
  if (joined.startsWith('analytics')) return 'analytics';
  if (joined.startsWith('team')) return 'team';
  if (joined.startsWith('verification')) return 'verification';
  if (joined.startsWith('activity')) return 'activity';
  if (joined.startsWith('settings')) return 'settings';
  if (joined.startsWith('profile')) return 'profile';
  return 'overview';
}

export default async function OrganizationSubRoutePage({
  params,
}: {
  params: Promise<{ slug: string[] }>;
}) {
  const { slug = [] } = await params;
  const initialTab = resolveOrganizationTabFromSlug(slug);
  return (
    <OrganizationPortalWorkspace
      mode="dashboard"
      initialDashboardTab={initialTab}
    />
  );
}
