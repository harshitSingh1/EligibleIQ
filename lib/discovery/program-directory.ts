import type { OpportunityRecord } from '@/lib/opportunities-data';
import { selectCareerHubOpenings, type CareerHubId } from './career-hubs';

export interface RecurringProgram {
  slug: string; name: string; organization: string; hub: CareerHubId;
  url: string; overview: string; aliases: readonly string[];
  preparation: readonly string[];
}
export const PROGRAMS: readonly RecurringProgram[] = [
  {slug:'gsoc',name:'Google Summer of Code',organization:'Google',hub:'open-source',url:'https://summerofcode.withgoogle.com/',overview:'Mentored open-source contributions. Not Google employment.',aliases:['Google Summer of Code','GSoC'],preparation:['Explore participating projects','Read contribution guidelines','Discuss ideas with mentors','Draft a proposal']},
  {slug:'outreachy',name:'Outreachy',organization:'Outreachy',hub:'open-source',url:'https://www.outreachy.org/',overview:'Open-source internships with cycle-specific eligibility.',aliases:['Outreachy'],preparation:['Review eligibility','Explore projects','Prepare contributions','Check application instructions']},
  {slug:'lfx-mentorship',name:'LFX Mentorship',organization:'Linux Foundation',hub:'open-source',url:'https://lfx.linuxfoundation.org/tools/mentorship/',overview:'Mentorship through participating open-source projects.',aliases:['LFX Mentorship'],preparation:['Explore projects','Review prerequisites','Prepare portfolio','Check application instructions']},
  {slug:'tcs-ion-nqt',name:'TCS iON NQT',organization:'TCS iON',hub:'exam-to-career',url:'https://www.tcsion.com/hub/national-qualifier-test/',overview:'Assessment score-based career discovery; employer selection is separate.',aliases:['TCS iON NQT'],preparation:['Check test format','Practice assessments','Review score validity','Find accepting employers']},
  {slug:'cloud-arcade',name:'Google Cloud Arcade',organization:'Google Cloud',hub:'developer-programs',url:'https://www.cloudskillsboost.google/',overview:'Cloud learning challenges with edition-specific rules.',aliases:['Google Cloud Arcade','Cloud Arcade'],preparation:['Explore learning paths','Practice cloud labs','Read current rules','Track completed tasks']},
  {slug:'sih',name:'Smart India Hackathon',organization:'Smart India Hackathon',hub:'hackathons',url:'https://www.sih.gov.in/',overview:'Innovation challenges with edition-specific team and institutional rules.',aliases:['Smart India Hackathon'],preparation:['Review problem statements','Check team rules','Build a prototype','Prepare a demonstration']},
  {slug:'nats',name:'National Apprenticeship Training Scheme',organization:'NATS',hub:'apprenticeships',url:'https://nats.education.gov.in/',overview:'Employer-specific supervised apprenticeship training.',aliases:['National Apprenticeship Training Scheme','NATS'],preparation:['Check qualifications','Register on official portal','Review employer terms','Prepare documents']},
  {slug:'naps',name:'National Apprenticeship Promotion Scheme',organization:'NAPS',hub:'apprenticeships',url:'https://www.apprenticeshipindia.gov.in/',overview:'Apprenticeship discovery under published scheme rules.',aliases:['National Apprenticeship Promotion Scheme','NAPS'],preparation:['Review trade requirements','Explore employers','Check training agreement','Apply on portal']},
  {slug:'national-scholarship-portal',name:'National Scholarship Portal',organization:'Government of India',hub:'scholarships',url:'https://scholarships.gov.in/',overview:'A directory of scholarship schemes, each with its own eligibility and dates.',aliases:['National Scholarship Portal'],preparation:['Identify relevant scheme','Check income and academic rules','Prepare documents','Review submission instructions']},
  {slug:'aicte-internships',name:'AICTE Internship Portal',organization:'AICTE',hub:'internships',url:'https://internship.aicte-india.org/',overview:'An internship discovery portal; host organizations set their own conditions.',aliases:['AICTE Internship Portal'],preparation:['Explore hosts','Verify internship terms','Prepare profile','Apply to relevant listing']},
];
export function getProgram(slug:string) { return PROGRAMS.find(p=>p.slug===slug); }
// Conservative association: explicit title prefix and exact official hostname.
// Never infer a current cycle from a directory page, summary mention or historical dates.
export function selectProgramCycles(program:RecurringProgram, records:OpportunityRecord[], now=new Date()) {
  const host=new URL(program.url).hostname.replace(/^www\./,'');
  return selectCareerHubOpenings(records,program.hub,now).filter(r=>{
    try {
      const source=new URL(r.officialUrl);
      const sourceHost=source.hostname.replace(/^www\./,'');
      if(source.protocol!=='https:' || sourceHost!==host || r.verificationStatus!=='officially_verified') return false;
      const title=r.title.toLowerCase().trim();
      return program.aliases.some(a=>title===a.toLowerCase() || title.startsWith(a.toLowerCase()+' ') || title.startsWith(a.toLowerCase()+':'));
    } catch {return false;}
  });
}
