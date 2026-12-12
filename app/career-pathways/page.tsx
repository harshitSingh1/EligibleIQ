import type { Metadata } from 'next';
import PathwayExplorer from '@/components/career/PathwayExplorer';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Career Pathways | EligibleIQ',
  description:
    'Interactive dimensional map connecting your degree and interests across all eleven verified student career hubs.',
};

export default async function Page() {
  const records = await loadPublishedOpportunityCatalogue({
    strictVerifiedOnly: true,
  }).catch(() => null);
  return <PathwayExplorer records={records || []} unavailable={records === null} />;
}
