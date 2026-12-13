import { notFound } from 'next/navigation';
import ProgramDetailView from '@/components/career/ProgramDetailView';
import { selectProgramCycles } from '@/lib/discovery/program-directory';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import {
  loadPublishedProgramBySlugServer,
  loadPublishedProgramsDirectoryServer,
} from '@/lib/programs-exams/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const program = await loadPublishedProgramBySlugServer((await params).slug);
  return program
    ? {
        title: `${program.name} | EligibleIQ`,
        description: program.overview,
      }
    : {
        title: 'Program not found',
        robots: { index: false, follow: false },
      };
}

export default async function ProgramPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [allPrograms, records] = await Promise.all([
    loadPublishedProgramsDirectoryServer(),
    loadPublishedOpportunityCatalogue({ strictVerifiedOnly: true }).catch(() => null),
  ]);
  const program = allPrograms.find((item) => item.slug === slug.trim().toLowerCase());
  if (!program) notFound();

  const cycles = records ? selectProgramCycles(program, records) : [];
  const relatedPrograms = allPrograms.filter(
    (item) => item.slug !== program.slug && item.hub === program.hub
  );

  return (
    <ProgramDetailView
      program={program}
      cycles={cycles}
      catalogueUnavailable={records === null}
      relatedPrograms={relatedPrograms}
    />
  );
}
