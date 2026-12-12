import type { Metadata } from 'next';
import EligibilityExplorer from '@/components/career/EligibilityExplorer';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Eligibility Explorer | EligibleIQ',
  description:
    'Private visual requirement check comparing your degree, batch, skills, and self-reported exams against verified opportunities.',
};

export default async function Page() {
  const records = await loadPublishedOpportunityCatalogue({
    strictVerifiedOnly: true,
  }).catch(() => null);
  return <EligibilityExplorer records={records || []} unavailable={records === null} />;
}
