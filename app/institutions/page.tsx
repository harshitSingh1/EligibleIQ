import PublicSiteFooter from '@/components/PublicSiteFooter';
import InstitutionsDirectoryClient, {type Provider} from '@/components/career/InstitutionsDirectoryClient';
import {loadPublicOrganizationsDirectory} from '@/lib/seo/public-organization-server';
import {loadPublishedOpportunityCatalogue} from '@/lib/catalogue/server';
import {loadPublishedProgramsDirectoryServer} from '@/lib/programs-exams/server';
import {selectProgramCycles} from '@/lib/discovery/program-directory';
import {getIstCalendarDateKey} from '@/lib/opportunities-data';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Companies & Institutions | EligibleIQ',
  description: 'Find student programs, check open application windows and explore verified organization profiles.',
};

export default async function InstitutionsPage(){
  const catalogue=loadPublishedOpportunityCatalogue({strictVerifiedOnly:true}).catch(()=>null);
  const [directory,programs,records]=await Promise.all([
    loadPublicOrganizationsDirectory(catalogue),
    loadPublishedProgramsDirectoryServer(),
    catalogue,
  ]);
  const grouped=new Map<string,Provider>();
  const now=new Date();
  const today=getIstCalendarDateKey(now);
  for(const program of programs){
    const name=program.organization.trim();
    const key=name.toLowerCase();
    const provider=grouped.get(key)??{name,programs:[] as Provider['programs']};
    const {slug,hub,categoryLabel,aliases,url,geography}=program;
    const open=!!program.explicitCycles?.some(c=>c.openingDate<=today&&today<=c.deadline)
      || !!(records && selectProgramCycles(program,records,now).length);
    provider.programs.push({slug,name:program.name,hub,categoryLabel,aliases,url,geography,open});
    grouped.set(key,provider);
  }
  const organizations=directory.organizations.map(({id,displayName,slug,organizationType,industryDomain,publicLocation,description})=>
    ({id,displayName,slug,organizationType,industryDomain,publicLocation,description}));
  return <>
    <a className="eiq-skip-link" href="#main-content">Skip to main content</a>
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-8">
      <InstitutionsDirectoryClient providers={[...grouped.values()]} organizations={organizations}
        organizationsAvailable={directory.available} catalogueAvailable={records!==null}/>
    </main>
    <PublicSiteFooter/>
  </>;
}
