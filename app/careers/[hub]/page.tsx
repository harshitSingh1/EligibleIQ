import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CareerHub from '@/components/career/CareerHub';
import { CAREER_HUBS, selectCareerHubOpenings, type CareerHubId } from '@/lib/discovery/career-hubs';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import {
  loadPublishedExamDefinitionsServer,
  loadPublishedProgramsDirectoryServer,
} from '@/lib/programs-exams/server';

export const dynamic = 'force-dynamic';

function isHub(value: string): value is CareerHubId {
  return Object.prototype.hasOwnProperty.call(CAREER_HUBS, value);
}

export async function generateMetadata({ params }: { params: Promise<{ hub: string }> }): Promise<Metadata> {
  const { hub } = await params;
  if (!isHub(hub)) return { title: 'Career hub not found | EligibleIQ', robots: { index: false, follow: false } };
  return { title: CAREER_HUBS[hub].title + ' | EligibleIQ', description: CAREER_HUBS[hub].intro };
}

export default async function CareerHubPage({ params }: { params: Promise<{ hub: string }> }) {
  const { hub } = await params;
  if (!isHub(hub)) notFound();
  const [catalogue, examDefinitions, allPrograms] = await Promise.all([
    loadPublishedOpportunityCatalogue({ strictVerifiedOnly: true }).catch(() => null),
    hub==='exam-to-career' ? loadPublishedExamDefinitionsServer().catch(() => []) : [],
    loadPublishedProgramsDirectoryServer().catch(() => []),
  ]);
  const hubPrograms = allPrograms.filter((program) => program.hub === hub);
  return (
    <CareerHub key={hub}
      hub={hub}
      openings={catalogue ? selectCareerHubOpenings(catalogue, hub) : []}
      unavailable={catalogue === null}
      examDefinitions={examDefinitions}
      hubPrograms={hubPrograms}
    />
  );
}
