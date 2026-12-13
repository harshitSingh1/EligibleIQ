import type { Metadata } from 'next';
import PathwayExplorer from '@/components/career/PathwayExplorer';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import {
  loadPublishedExamDefinitionsServer,
  loadPublishedProgramsDirectoryServer,
} from '@/lib/programs-exams/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Career Pathways | EligibleIQ',
  description:
    'Interactive dimensional map connecting your degree and interests across all eleven verified student career hubs.',
};

export default async function Page() {
  const [records, examDefinitions, programs] = await Promise.all([
    loadPublishedOpportunityCatalogue({
      strictVerifiedOnly: true,
    }).catch(() => null),
    loadPublishedExamDefinitionsServer().catch(() => []),
    loadPublishedProgramsDirectoryServer().catch(() => []),
  ]);
  return (
    <PathwayExplorer
      records={records || []}
      unavailable={records === null}
      examDefinitions={examDefinitions}
      programs={programs}
    />
  );
}
