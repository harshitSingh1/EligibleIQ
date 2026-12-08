import React from 'react';
import { OrganizationPortalWorkspace } from '@/components/OrganizationPortalWorkspace';

export default async function PublicCampaignPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <OrganizationPortalWorkspace mode="public_campaign" slug={slug} />;
}
