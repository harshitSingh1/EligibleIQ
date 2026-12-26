'use client';

import {useContext, useEffect, useMemo, useRef, useState} from 'react';
import {ListingAudience, useAudienceListings} from '../ListingAudience';
import Link from 'next/link';
import {ArrowRight, ArrowUpRight, CalendarDays, ChevronDown, Columns3, Search, GraduationCap, Compass, Route as GuideSymbol} from 'lucide-react';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import {CareerHubHeroVector} from './CareerHubIllustrations';
import {ACADEMIC_STAGES, type AcademicStage} from '@/lib/opportunities-data';
import {evaluateHardOpportunityEligibility} from '@/lib/passport/eligibility-recommendation-engine';
import {prepareRoutes, prompts, routeKey, stageRank, stageTag, uniqueListings, type RouteCard} from '@/lib/discovery/hub-planner';
import {
  CAREER_HUBS,
  EXAM_PATHWAYS,
  EXPERIENCE_TRACKS,
  FRESHER_TRACKS,
  GOV_TECH_ROUTES,
  HUB_DEGREES,
  classifyFresherTrack,
  classifyGovTechRoute,
  hasDocumentedMonetaryFunding,
  isVirtualSimulationRecord,
  matchesExamPathway,
  matchesExperienceTrack,
  matchesHubDegree,
  type CareerHubId,
  type ExamPathwayId,
  type HubDegree,
} from '@/lib/discovery/career-hubs';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import type { PublicExamDefinition, PublicRecurringProgram } from '@/lib/programs-exams/types';
import styles from './CareerHub.module.css';

function Guide({card,fit}:{card:RouteCard;fit:boolean}){
  const {program,exam,steps}=card;
  return <article className={styles.guide} data-route={card.key}>
    <div className={styles.line}>
      <span className={styles.badge}>{fit?'Suggested for your year':card.tag}</span>
      <a href={card.url} target="_blank" rel="noopener noreferrer" aria-label={'Official portal for '+card.title}>Official site <ArrowUpRight size={15}/></a>
    </div>
    <h3>{card.title}</h3>
    <p>{card.summary}</p>
    {program?.eligibilityInfo?.stageLabels?.length ? <small>{program.eligibilityInfo.stageLabels.join(' · ')}</small>:null}
    <div className={styles.actions}>
      {!!steps?.length && <details>
        <summary>How to start <ChevronDown size={15}/></summary>
        <ol>{steps.map((step,i)=><li key={i}><strong>{step.label}</strong> {step.detail}</li>)}</ol>
        {exam && <p>{exam.disclaimer}</p>}
      </details>}
      {program && <Link href={'/programs/'+program.slug}>Full guide <ArrowRight size={15}/></Link>}
      {exam && !program && <Link href="/?tab=passport&section=skills">Add score <ArrowRight size={15}/></Link>}
    </div>
  </article>
}

export default function CareerHub({
  hub,
  openings: rawListings,
  unavailable,
  examDefinitions = [],
  hubPrograms = [],
}: {
  hub: CareerHubId;
  openings: OpportunityRecord[];
  unavailable: boolean;
  examDefinitions?: PublicExamDefinition[];
  hubPrograms?: PublicRecurringProgram[];
}) {
  const visible=useAudienceListings(rawListings);
  const openings=useMemo(()=>uniqueListings(visible),[visible]);
  const profile=useContext(ListingAudience);
  const [override,choose]=useState<AcademicStage|'All'>();
  const stage=override==='All'?undefined:override||profile?.academicStage||undefined;
  const [expanded,expand]=useState(false);
  const [otherYears,showOtherYears]=useState(false);
  const [limit,setLimit]=useState(6);
  const config = CAREER_HUBS[hub];
  const tabsRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const centerActiveTab = () => {
      const nav = tabsRef.current;
      if (!nav || nav.scrollWidth <= nav.clientWidth) return;
      const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active) return;
      const navRect = nav.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      const offsetWithinNav = activeRect.left - navRect.left + nav.scrollLeft;
      const targetLeft = offsetWithinNav - (nav.clientWidth - activeRect.width) / 2;
      nav.scrollLeft = Math.max(0, targetLeft);
    };
    centerActiveTab();
    window.addEventListener('resize', centerActiveTab);
    return () => window.removeEventListener('resize', centerActiveTab);
  }, [hub]);

  const [degree, setDegree] = useState<HubDegree | 'All'>('All');
  const [query, setQuery] = useState('');
  const [exam, setExam] = useState('All');
  const [experienceTrack, setExperienceTrack] = useState('all');
  const experienceTracks = EXPERIENCE_TRACKS[hub];
  const tracks=hub==='freshers'?FRESHER_TRACKS:
    hub==='government-tech'?GOV_TECH_ROUTES.map(r=>({id:r.id,label:r.domain})):
    hub==='exam-to-career'?EXAM_PATHWAYS.map(r=>({id:r.id,label:r.title})):experienceTracks??[];
  const selected=experienceTrack;
  const tag=profile?.educationStatus==='Postgraduate' && override===undefined?'postgraduate':stageTag(stage);
  const matchingGuide=(card:RouteCard)=>!!tag && !!card.program?.eligibilityInfo?.stages.includes(tag);
  const search=query.trim().toLowerCase();
  const resources=useMemo(()=>prepareRoutes(hub,hubPrograms,examDefinitions),[hub,hubPrograms,examDefinitions]);
  const byName=new Map(resources.flatMap(c=>[c.title,c.program?.name,c.exam?.officialName]
    .filter((name):name is string=>!!name).map(name=>[routeKey(name),c] as const)));
  const activeKeys=new Set(openings.map(o=>byName.get(routeKey(o.title))?.key));
  const guides=resources.filter(c=>!activeKeys.has(c.key) &&
    (!search || [c.title,c.summary,c.tag,c.program?.name,c.program?.organization,...c.program?.aliases??[],c.exam?.officialName,...c.exam?.aliases??[]].join(' ').toLowerCase().includes(search)))
    .sort((x,y)=>Number(matchingGuide(y))-Number(matchingGuide(x)) || Number(!!y.program)-Number(!!x.program));
  const guideCount=guides.filter(matchingGuide).length;
  const exams=Array.from(new Set(openings.map(o=>o.requiredExam).filter(x=>x&&x!=='None'))).sort();
  const ranked=useMemo(()=>openings.map(o=>{
    const rank=stageRank(o,stage);
    const assessment=profile?.degree && stage===profile.academicStage && rank!==2?
      evaluateHardOpportunityEligibility(o,profile):undefined;
    const priority=rank===2?5:assessment?.outcome==='potential_mismatch'?4:assessment?.outcome==='eligible'?0:rank+1;
    return {o,rank,assessment,priority};
  }).sort((a,b)=>a.priority-b.priority),[openings,profile,stage]);
  const results=ranked.filter(({o})=>{
    if(degree!=='All'&&!matchesHubDegree(o,degree))return false;
    if(exam!=='All'&&o.requiredExam!==exam)return false;
    if(selected!=='all'){
      if(hub==='freshers'&&classifyFresherTrack(o)!==selected)return false;
      if(hub==='government-tech'&&classifyGovTechRoute(o)!==selected)return false;
      if(hub==='exam-to-career'&&!matchesExamPathway(o,selected as ExamPathwayId))return false;
      if(experienceTracks&&!matchesExperienceTrack(o,hub,selected))return false;
    }
    return !search || [o.title,o.organization,o.classification,o.requiredExam,o.location,...o.requiredSkills??[]].join(' ').toLowerCase().includes(search);
  });
  const filtered=results.filter(r=>otherYears||r.rank!==2);
  const excluded=results.filter(r=>r.rank===2).length;
  const clear=()=>{setDegree('All');setExam('All');setExperienceTrack('all');setQuery('');setLimit(6)};
  const custom=search||degree!=='All'||exam!=='All'||selected!=='all';
  const gov=GOV_TECH_ROUTES.find(x=>x.id===selected);
  const tip=hub==='freshers'?FRESHER_TRACKS.find(x=>x.id===selected)?.summary:
    hub==='government-tech'?gov?.selectionBasis:experienceTracks?.find(x=>x.id===selected)?.distinction;
  const count=ranked.filter(x=>x.rank===0).length;
  return (
    <div className={styles.shell} data-hub={hub}>
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      

      <main id="main-content" tabIndex={-1} className={styles.main}>
        <nav ref={tabsRef} aria-label="Career hubs" className={styles.tabs}>
          {(Object.keys(CAREER_HUBS) as CareerHubId[]).map((id) => (
            <Link
              key={id} prefetch={false}
              href={`/careers/${id}`}
              aria-current={hub === id ? 'page' : undefined}
            >
              {CAREER_HUBS[id].title}
            </Link>
          ))}
        </nav>

        <section className={styles.hero}>
          <div>
            <span className={styles.eyebrow}><Compass size={16}/> Career explorer</span>
            <h1>{config.title}</h1>
            <p>{prompts[hub]}</p>
            <div className={styles.tools}>
              <label className={styles.stage}><GraduationCap size={20}/>
                <select aria-label="Your academic year" value={stage??'All'} onChange={e=>{choose(e.target.value as AcademicStage|'All');showOtherYears(false);setLimit(6);expand(false)}}>
                  <option value="All">All years</option>
                  {ACADEMIC_STAGES.map((x,i)=><option key={x} value={x}>{x}{i<3?' · Sem '+(2*i+1)+'–'+(2*i+2):''}</option>)}
                </select>
              </label>
              {!unavailable&&openings.length>0&&<span className={styles.stat}><GuideSymbol size={16}/>{stage?count+(count===1?' lists your year':' list your year'):openings.length+' open now'}</span>}
              {!openings.length && stage && <span className={styles.stat}><GuideSymbol size={16}/>{guideCount?guideCount+' suggested for your year':'Check each guide for year rules'}</span>}
              {profile?.academicStage && override!==undefined && <button onClick={()=>{choose(undefined);showOtherYears(false)}}>Use Passport</button>}
            </div>
          </div>
          <div aria-hidden="true" className={styles.art}><CareerHubHeroVector hub={hub}/></div>
        </section>

        <section id="openings" aria-labelledby="openings-title">
          <div className={styles.line}>
            <h2 id="openings-title">{unavailable?'Catalogue temporarily unavailable':!openings.length?'No verified openings right now':'Open now'}</h2>
            {openings.length>0 && <Link href="/?tab=discover">Explore all <ArrowRight size={16}/></Link>}
          </div>
          {unavailable?<p>Check the official sites below while we reconnect.</p>:!openings.length?
            <p>Check the official sites below for new dates.</p>:<>
            <div className={styles.filters} role="group" aria-label="Degree filter" onChangeCapture={()=>setLimit(6)}>
              <label><Search size={17}/><input type="search" aria-label="Search openings and guides" value={query} placeholder="Search roles, skills or guides" onChange={e=>setQuery(e.target.value)}/></label>
              <select aria-label="Qualification" value={degree} onChange={e=>setDegree(e.target.value as HubDegree|'All')}>
                <option value="All">All degrees</option>{HUB_DEGREES.map(x=><option key={x}>{x}</option>)}
              </select>
              {tracks.length>0&&<select aria-label="Track" value={selected} onChange={e=>setExperienceTrack(e.target.value)}>
                <option value="all">All tracks</option>{tracks.map(t=><option value={t.id} key={t.id}>{t.label}</option>)}
              </select>}
              {exams.length>0&&<select aria-label="Exam" value={exam} onChange={e=>setExam(e.target.value)}>
                <option value="All">All exams</option>{exams.map(x=><option key={x} value={x}>{x}</option>)}
              </select>}
              {custom&&<button onClick={clear}>Clear filters</button>}
            </div>
            {tip&&<p>{tip} {gov&&<a href={gov.portalUrl} target="_blank" rel="noopener noreferrer">Official portal ↗</a>}</p>}
            <div className={styles.line} aria-live="polite">
              <p>{filtered.length?filtered.length+(filtered.length===1?' result':' results')+' · Best fit first':excluded?'No openings listed for this year.':'No openings match these filters.'}</p>
              {excluded>0&&<button onClick={()=>showOtherYears(!otherYears)}>{otherYears?'Hide other years':'Show other years ('+excluded+')'}</button>}
            </div>
            <div className={styles.grid}>
              {filtered.slice(0,limit).map(({o,assessment,rank})=>{
                const link='/opportunities/'+encodeURIComponent(o.slug||o.id);
                const status=rank===2?'Other year':assessment?.outcome==='potential_mismatch'?'Check requirements':
                  assessment?.outcome==='eligible'?'Likely eligible':rank===0?'Your year is listed':o.eligibleStages?.join(' · ')||'Year unspecified';
                const guide=byName.get(routeKey(o.title));
                return <article key={o.id} className={styles.job} data-listing={o.category}>
                  <div className={styles.line}><span className={styles.badge}>{status}</span><small><CalendarDays size={14}/>{o.deadline}</small></div>
                  <p>{o.organization}</p>
                  <h3><Link href={link}>{o.title}</Link></h3>
                  <p>{[o.workMode,o.location,o.compensation!=='Not specified'&&o.compensation,o.requiredExam!=='None'&&o.requiredExam].filter(Boolean).join(' · ')}</p>
                  {o.eligibleBatches?.length>0&&<small>Batch · {o.eligibleBatches.join(', ')}</small>}
                  {assessment?.outcome==='potential_mismatch'&&<small>{assessment.failedMandatoryRequirements[0]?.explanation||assessment.headlineReason}</small>}
                  {hub==='hackathons'&&o.ppoAvailable&&<small>PPO available</small>}
                  {hub==='virtual-experience'&&(isVirtualSimulationRecord(o)||matchesExperienceTrack(o,hub,'simulation'))&&<small>Practice simulation (not employment)</small>}
                  {hub==='research-fellowships'&&hasDocumentedMonetaryFunding(o)&&<small>Documented funding</small>}
                  <div className={styles.actions}>
                    <Link className={styles.cta} href={link}>Check eligibility <ArrowRight size={16}/></Link>
                    {guide?.program&&<Link href={'/programs/'+guide.program.slug}>Guide</Link>}
                    <Link href={'/opportunity-comparison?compare='+encodeURIComponent(o.id)} aria-label={'Compare '+o.title}><Columns3 size={16}/> Compare</Link>
                  </div>
                </article>
              })}
            </div>
            {filtered.length>limit&&<button className={styles.more} onClick={()=>setLimit(limit+6)}>Show more openings · {filtered.length-limit} left</button>}
          </>}
        </section>

        <section id="hub-diagram" aria-labelledby="guides-title">
          <div className={styles.line}>
            <h2 id="guides-title">Prepare for the next round</h2>
            <Link href="/programs">Program library <ArrowRight size={16}/></Link>
          </div>
          {hub==='research-fellowships'?<p>No assumed eligibility or funding.</p>:openings.length>0&&<p>Program guides · Check the official site for dates.</p>}
          {!openings.length&&resources.length>6&&<div className={styles.filters}><label><Search size={17}/><input type="search" aria-label="Search guides" value={query} placeholder="Find a program or exam" onChange={e=>setQuery(e.target.value)}/></label></div>}
          <div className={styles.grid}>
            {guides.slice(0,expanded?undefined:6).map(card=><Guide key={card.key} card={card} fit={matchingGuide(card)}/>)}
          </div>
          {!guides.length&&<p>No matching guides. {search&&<button onClick={()=>setQuery('')}>Clear search</button>}</p>}
          {guides.length>6&&<button className={styles.more} onClick={()=>expand(!expanded)}>{expanded?'Show fewer guides':'See '+(guides.length-6)+' more guides'} <ChevronDown size={16}/></button>}
          <div className={styles.actions}>
            <Link href="/institutions">Browse institutions <ArrowRight size={15}/></Link>
            <Link href="/?tab=passport">{hub==='exam-to-career'?'Update exam scores':'Update Passport'} <ArrowRight size={15}/></Link>
          </div>
        </section>
      </main>
      <PublicSiteFooter/>
    </div>
  );
}
