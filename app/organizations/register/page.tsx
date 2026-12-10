import React from 'react';
import type { Metadata } from 'next';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';

export const metadata: Metadata = {
  title: 'Register Organization | EligibleIQ',
  description: 'Register and verify your organization on EligibleIQ.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function OrganizationRegisterPage() {
  return <OrganizationPortalWorkspace mode="register" />;
}
