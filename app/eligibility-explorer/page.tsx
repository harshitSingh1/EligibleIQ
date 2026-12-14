import type { Metadata } from 'next';
import EligibilityExplorer from '@/components/career/EligibilityExplorer';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import { loadPublishedProgramsDirectoryServer } from '@/lib/programs-exams/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Eligibility Explorer | EligibleIQ',
  description:
    'Private visual requirement check comparing your degree, batch, skills, and self-reported exams against verified opportunities.',
};

export default async function Page() {
  const [records, programs] = await Promise.all([
    loadPublishedOpportunityCatalogue({ strictVerifiedOnly: true }).catch(() => null),
    loadPublishedProgramsDirectoryServer().catch(() => []),
  ]);
  return (
    <EligibilityExplorer
      records={records || []}
      unavailable={records === null}
      programs={programs}
    />
  );
}
