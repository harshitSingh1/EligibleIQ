import React from 'react';
import type { Metadata } from 'next';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';

export const metadata: Metadata = {
  title: 'Organization Onboarding | EligibleIQ',
  description: 'Complete organization onboarding and verification on EligibleIQ.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function OrganizationOnboardingPage() {
  return <OrganizationPortalWorkspace mode="register" />;
}
