import React from 'react';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';

export default function OrganizationDashboardRootPage() {
  return (
    <OrganizationPortalWorkspace
      mode="dashboard"
      initialDashboardTab="overview"
    />
  );
}
