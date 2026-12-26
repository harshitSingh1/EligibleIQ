'use client';

import {useContext, useMemo, useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowUpRight, Briefcase, Code2, Compass, GraduationCap, RotateCcw, Route as GuideSymbol,
  Trophy, FlaskConical, Laptop, Landmark, ScrollText, Users, GitBranch, Hammer, Wallet, Building2, Backpack} from 'lucide-react';
import {ListingAudience, useAudienceListings} from '../ListingAudience';
import PublicSiteFooter from '../PublicSiteFooter';
import {CareerPathwaysHeroVector} from './StudentToolsIllustrations';
import {PATHWAY_DEGREES, PATHWAY_GROUPS, verifiedExplorerRecords, type PathwayGroupId} from '@/lib/discovery/student-pathways';
import {CAREER_HUBS, matchesCareerHub, type CareerHubId} from '@/lib/discovery/career-hubs';
import type {OpportunityRecord} from '@/lib/opportunities-data';
import {uniqueListings} from '@/lib/discovery/hub-planner';
import s from '../StudentBrowse.module.css';
import p from './Pathways.module.css';

const routes = {
  work: [Briefcase, 'Find your first role'],
  build: [Code2, 'Build experience'],
  learn: [GraduationCap, 'Learning & funding'],
} as const;
const steps: Record<CareerHubId, [typeof Briefcase, string]> = {
  freshers: [Building2, 'Check which hiring drives accept your batch.'],
  'exam-to-career': [ScrollText, 'See where you can use your scorecard.'],
  'government-tech': [Landmark, 'Check the degree and exam rules for public roles.'],
  apprenticeships: [Hammer, 'Compare training periods and stipends.'],
  'open-source': [GitBranch, 'Pick a project and try a beginner issue.'],
  internships: [Backpack, 'Match the start date to your semester break.'],
  hackathons: [Trophy, 'Choose a challenge and check team sizes.'],
  'virtual-experience': [Laptop, 'Try a job simulation before choosing a role.'],
  'developer-programs': [Users, 'Find a student community or mentorship program.'],
  'research-fellowships': [FlaskConical, 'Shortlist labs working on a topic you enjoy.'],
  scholarships: [Wallet, 'Check income and grade cutoffs before applying.'],
};
const benefits: Record<CareerHubId, string> = {
  freshers: 'Graduate hiring gives you a way into a first role without a long work history.',
  'exam-to-career': 'One score may unlock several shortlists where employers accept the same exam.',
  'government-tech': 'Public labs let you apply technical skills to problems like energy and transport.',
  apprenticeships: 'Supervised work helps you learn a trade while earning a stipend.',
  'open-source': 'A merged contribution shows employers how you handle code review.',
  internships: 'A supervisor can vouch for your work when you apply for a full-time role.',
  hackathons: 'A working demo gives you a concrete teamwork story for interviews.',
  'virtual-experience': 'Sample tasks help you test a role before committing to an internship.',
  'developer-programs': 'Mentors and peers can give you feedback on your first projects.',
  'research-fellowships': 'Lab work can strengthen a graduate application with evidence of research skills.',
  scholarships: 'Funding can free up time for study, projects or an internship.',
};
const stages = ['First Year','Second Year','Third Year','Final Year','Recent Graduate','Early Career (0-3 Yrs)'];

export default function PathwayExplorer({records, unavailable}: {
  records: OpportunityRecord[];
  unavailable: boolean;
}) {
  const profile = useContext(ListingAudience);
  const listings = useAudienceListings(records);
  const router = useRouter();
  const [year, setYear] = useState<string>();
  const [course, setCourse] = useState<string>();
  const [goal, setGoal] = useState('');
  const stage = year ?? (profile?.academicStage || '');
  const degree = course ?? (profile?.degree || '');
  const degrees = [...new Set([...PATHWAY_DEGREES, degree].filter(Boolean))];
  const live = useMemo(() => unavailable ? [] : uniqueListings(verifiedExplorerRecords(listings))
    .filter(o => (!stage || o.eligibleStages?.some(x => x === stage)) &&
      (!degree || o.eligibleDegrees?.some(x => x.trim().toLowerCase() === degree.toLowerCase()))),
    [listings, unavailable, stage, degree]);
  const first: PathwayGroupId = stages.slice(3).includes(stage) ? 'work' : 'build';
  const groups = PATHWAY_GROUPS.filter(g => !goal || g.id === goal)
    .sort((a,b) => Number(b.id === first) - Number(a.id === first));
  const seen = new Set<string>();
  const lanes = groups.map(g => {
    const nodes = g.hubs.map(id => {
      const openings = live.filter(o => !seen.has(o.id) && matchesCareerHub(o,id));
      openings.forEach(o => seen.add(o.id));
      return {id, openings};
    }).sort((a,b) => b.openings.length - a.openings.length);
    return {...g, nodes};
  });

  return <>
    <main className={s.page+' mx-auto w-full max-w-7xl px-4 py-6 sm:px-8'} id="main-content">
      <header className={s.hero}>
        <div>
          <span className={s.kicker}><Compass size={16}/>Career pathways</span>
          <h1>Where can I start?</h1>
          <Link href="/?tab=matches"><GuideSymbol size={16}/>Check my Passport matches <ArrowUpRight size={16}/></Link>
        </div>
        <div className={s.art} aria-hidden="true"><CareerPathwaysHeroVector/></div>
      </header>
      <div className={p.filters}>
        <label>Study stage<select value={stage} onChange={e=>setYear(e.target.value)}>
          <option value="">All stages</option>{stages.map(x=><option key={x}>{x}</option>)}
        </select></label>
        <label>Degree<select value={degree} onChange={e=>setCourse(e.target.value)}>
          <option value="">All degrees</option>{degrees.map(x=><option key={x}>{x}</option>)}
        </select></label>
        <label>My goal<select value={goal} onChange={e=>setGoal(e.target.value)}>
          <option value="">Explore all paths</option>
          {PATHWAY_GROUPS.map(g=><option key={g.id} value={g.id}>{routes[g.id][1]}</option>)}
        </select></label>
        {(stage || degree || goal) && <button onClick={()=>{setYear('');setCourse('');setGoal('')}}><RotateCcw size={15}/>Reset</button>}
      </div>
      <div role="status" className={p.status}>
        {unavailable ? <>Catalogue unavailable. Guides are still available. <button onClick={()=>router.refresh()}>Retry</button></> :
          seen.size === 0 ? <>{stage || degree || goal
            ? 'No verified openings match these filters. Reset them or explore a guide below.'
            : 'No verified openings right now. Choose a guide below to start preparing.'}</> :
          <><strong>{seen.size} {seen.size===1?'opening':'openings'}</strong>
          {stage || degree ? ' with your selection listed. Check the remaining criteria.' : ' across these paths. Choose your stage to narrow the list.'}</>}
      </div>
      <section className={p.tree} aria-label="Career tree">
        <div className={p.root}>
          <GitBranch size={19} aria-hidden="true"/>
          {[degree,stage].filter(Boolean).join(' · ') || 'Your starting point'}
        </div>
        <div className={p.lanes}>
        {lanes.map(({id,nodes})=>{
          const [Symbol,label] = routes[id];
          return <section key={id} className={p.lane} data-route={id}>
            <h2><span><Symbol size={21}/></span>{label}</h2>
            {nodes.map(({id:hub,openings})=>{
              const [Icon,tip] = steps[hub];
              return <article className={p.node} key={hub}>
                <Icon size={18} aria-hidden="true"/>
                <h3><Link prefetch={false} href={'/programs?hub='+hub}>{CAREER_HUBS[hub].title}<ArrowUpRight size={15}/></Link></h3>
                <p>{tip}</p>
                <div className={p.benefit}>
                  <GuideSymbol size={15} aria-hidden="true"/>
                  <span><span className="sr-only">Why it matters. </span>{benefits[hub]}</span>
                </div>
                {!!openings.length && <details>
                  <summary>{openings.length} {openings.length===1?'opening':'openings'}</summary>
                  {openings.map(o=><Link prefetch={false} key={o.id} href={'/opportunities/'+encodeURIComponent(o.slug||o.id)}>{o.title}<ArrowUpRight size={14}/></Link>)}
                </details>}
              </article>;
            })}
          </section>;
        })}
        </div>
      </section>
    </main>
    <PublicSiteFooter/>
  </>;
}

