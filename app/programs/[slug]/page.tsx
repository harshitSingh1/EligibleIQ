import { notFound } from 'next/navigation';
import ProgramDetailView from '@/components/career/ProgramDetailView';
import { PROGRAMS, getProgram, selectProgramCycles } from '@/lib/discovery/program-directory';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const program = getProgram((await params).slug);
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
  const program = getProgram((await params).slug);
  if (!program) notFound();

  const records = await loadPublishedOpportunityCatalogue({ strictVerifiedOnly: true }).catch(
    () => null
  );
  const cycles = records ? selectProgramCycles(program, records) : [];
  const relatedPrograms = PROGRAMS.filter(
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
