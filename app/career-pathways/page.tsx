import type { Metadata } from 'next';
import PathwayExplorer from '@/components/career/PathwayExplorer';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Career Pathways | EligibleIQ',
  description:
    'Explore career paths and verified openings by study stage, degree and goal.',
};

export default async function Page() {
  const records = await loadPublishedOpportunityCatalogue({
    strictVerifiedOnly: true,
  }).catch(() => null);
  return <PathwayExplorer records={records || []} unavailable={records === null} />;
}
