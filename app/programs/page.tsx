import PublicSiteFooter from '@/components/PublicSiteFooter';
import ProgramsDirectoryClient from '@/components/career/ProgramsDirectoryClient';
import { selectProgramCycles } from '@/lib/discovery/program-directory';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import { loadPublishedProgramsDirectoryServer } from '@/lib/programs-exams/server';
import {CAREER_HUBS,type CareerHubId} from '@/lib/discovery/career-hubs';
import {getIstCalendarDateKey} from '@/lib/opportunities-data';
import {loadPublishedExamDefinitionsServer} from '@/lib/programs-exams/server';
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Program Library | EligibleIQ',
  description:
    'Search established student programs, explore preparation journeys, and inspect verified open cycles without fabricated dates.',
};

export default async function ProgramsPage({searchParams}:{searchParams:Promise<{hub?:string}>}){
  const {hub}=await searchParams;
  const initialHub=hub && Object.hasOwn(CAREER_HUBS,hub)?hub as CareerHubId:'all';
  const [programs,records,exams]=await Promise.all([
    loadPublishedProgramsDirectoryServer(),
    loadPublishedOpportunityCatalogue({strictVerifiedOnly:true}).catch(()=>null),
    loadPublishedExamDefinitionsServer().catch(()=>[]),
  ]);
  const today=getIstCalendarDateKey(new Date());
  const openCycleCounts:Record<string,number>={};
  for(const program of programs){
    const cycles=new Set((records?selectProgramCycles(program,records):[]).map(o=>o.officialUrl+'|'+o.deadline));
    for(const c of program.explicitCycles??[]){
      if(c.openingDate<=today&&today<=c.deadline)cycles.add(c.applicationUrl+'|'+c.deadline);
    }
    openCycleCounts[program.slug]=cycles.size;
  }
  return <>
    <main id="main-content" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-8">
      <ProgramsDirectoryClient key={initialHub} initialHub={initialHub} exams={exams} programs={programs}
        openCycleCounts={openCycleCounts} catalogueUnavailable={records===null}/>
    </main>
    <PublicSiteFooter/>
  </>;
}
