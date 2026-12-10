import React from 'react';
import type { Metadata } from 'next';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';

export const metadata: Metadata = {
  title: 'Organization Dashboard | EligibleIQ',
  description: 'Private organization portal workspace for EligibleIQ partners.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function OrganizationDashboardRootPage() {
  return (
    <OrganizationPortalWorkspace
      mode="dashboard"
      initialDashboardTab="overview"
    />
  );
}
