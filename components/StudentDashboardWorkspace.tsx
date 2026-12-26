'use client';

import Link from 'next/link';
import {useState,useMemo} from 'react';
import { Identity, Tags } from './ListingIdentity';
import ui from './ListingIdentity.module.css';
import { closingFor, rewardFor, placeFor } from '@/lib/detail/listing-display';
import {Bookmark,CalendarDays,Search,BadgeCheck as GuideSymbol,ArrowUpRight,EyeOff,Compass,MapPin,CheckCircle2,Clock3} from 'lucide-react';
import {type OpportunityRecord,type StudentProfile,type TrackedApplication} from '@/lib/opportunities-data';
import {type PassportSectionId,calculatePassportCompleteness,evaluateHardOpportunityEligibility} from '@/lib/passport/passport-engine';
import {getCanonicalPublishedOpportunities,selectPriorityActions} from '@/lib/dashboard/dashboard-selectors';
import type {PersonalReminder} from '@/lib/tracker/tracker-calendar-engine';
import {CAREER_HUBS,matchesCareerHub,type CareerHubId} from '@/lib/discovery/career-hubs';
import {uniqueListings} from '@/lib/discovery/hub-planner';
import {CareerHubHeroVector} from './career/CareerHubIllustrations';
import {experienceLabel} from '@/lib/passport/listing-terms';
import { OtherBoards } from './EmployerFeed';
import s from './StudentBrowse.module.css';

export interface StudentDashboardWorkspaceProps {
  opportunities: OpportunityRecord[];
  feedLoading?: boolean;
  isCatalogueLoading?: boolean;
  isCatalogueRefreshing?: boolean;
  catalogueLastUpdatedAt?: string | null;
  catalogueError?: string | null;
  isOffline?: boolean;
  onRetryCatalogue?: () => void;
  profile: StudentProfile;
  applications: TrackedApplication[];
  reminders?: PersonalReminder[];
  isAuthenticated: boolean;
  onInspectOpportunity: (oppId: string) => void;
  eligibleOnly: boolean;
  initialHub?: string|null;
  onToggleEligible: ()=>void;
  onHide:(id:string)=>void;
  onRestore:()=>void;
  onBookmark:(opp:OpportunityRecord,saved:boolean)=>void;
  onOpenRadar: (options?: { onlySaved?: boolean; sortBy?: string }) => void;
  onOpenPassport: (section?: PassportSectionId) => void;
  onOpenTracker: (
    subTab?: 'saved' | 'applications' | 'reminders' | 'calendar'
  ) => void;
}


export function StudentDashboardWorkspace({
  feedLoading,profile,opportunities,applications,eligibleOnly,onToggleEligible,onOpenPassport,onOpenTracker,
  onInspectOpportunity,onBookmark,onHide,onRestore,initialHub,isCatalogueLoading,isCatalogueRefreshing,
  catalogueError,isOffline,onRetryCatalogue,onOpenRadar
}:StudentDashboardWorkspaceProps){
  const [query,search]=useState('');
  const [category,chooseCategory]=useState('');
  const [mode,chooseMode]=useState('');
  const [order,sort]=useState('fit');
  const [soon,toggleSoon]=useState(false);
  const [experience,setExperience]=useState('all');
  const [direct,setDirect]=useState(false);
  const [limit,show]=useState(12);
  const hub=initialHub && Object.hasOwn(CAREER_HUBS,initialHub)?initialHub as CareerHubId:null;
  const pct=calculatePassportCompleteness(profile).overallPercentage;
  const published=useMemo(()=>uniqueListings(getCanonicalPublishedOpportunities(opportunities)),[opportunities]);
  const top=useMemo(()=>selectPriorityActions({opportunities:published,applications,profile,maxActions:1})[0],[published,applications,profile]);
  const data=useMemo(()=>published.map(o=>{
    const check=evaluateHardOpportunityEligibility(o,profile);
    const deadline=closingFor(o);
    const rank={eligible:0,more_information_needed:1,not_evaluated:2,potential_mismatch:3}[check.outcome];
    const date=deadline.date;
    return {o,check,deadline,rank,date:Number.isFinite(date)?date:Infinity};
  }),[published,profile]);
  const feedCount=data.filter(({o})=>o.id.startsWith('feed-')).length;
  const categories=[...new Set(published.map(o=>o.category))].sort();
  const saved=new Set(applications.filter(a=>a.isSavedBookmark!==false).map(a=>a.opportunityId));
  const hidden=new Set(profile.hiddenOpportunityIds??[]);
  const text=query.trim().toLowerCase();
  const matches=data.filter(x=>x.rank===0&&!x.deadline.isExpired&&!hidden.has(x.o.id));
  const filtered=data.filter(({o,deadline,date})=>
    (experience==='all'||(experience==='student' ? (o.minExperienceMonths===0 ||
      (['Internships','Apprenticeships'].includes(o.category) && !o.minExperienceMonths))
      : (o.minExperienceMonths!==undefined && o.minExperienceMonths>0 && o.minExperienceMonths<=Number(experience))))&&
    (!direct||o.id.startsWith('feed-'))&&(!hub||matchesCareerHub(o,hub))&&(!category||o.category===category)&&(!mode||(!o.workModeUnspecified&&o.workMode===mode))&&
    (!soon||Number.isFinite(date)&&!deadline.isExpired&&deadline.daysRemaining!==null&&deadline.daysRemaining<=7)&&
    (!text||[o.title,o.organization,o.location,o.category,o.requiredExam,...o.requiredSkills??[]].join(' ').toLowerCase().includes(text)));
  const eligibleIds=new Set(matches.map(x=>x.o.id));
  const eligibleRows=filtered.filter(x=>eligibleIds.has(x.o.id));
  const rows=(eligibleOnly?eligibleRows:filtered)
    .sort((a,b)=>Number(a.deadline.isExpired)-Number(b.deadline.isExpired)||
      (order==='az'?a.o.title.localeCompare(b.o.title):order==='fit'?a.rank-b.rank:0)||a.date-b.date);
  function reset(){
    setExperience("all");setDirect(false);search('');chooseCategory('');chooseMode('');sort('fit');toggleSoon(false);show(12);
    if(hub)window.location.assign('/?tab=dashboard');
    else if(eligibleOnly)onToggleEligible();
  }
  return <div className={s.page} data-testid="student-dashboard-workspace">
    <header className={s.hero}>
      <div>
        <span className={s.kicker}><Compass size={16}/> Dashboard {profile.academicStage&&' · '+profile.academicStage}</span>
        <h1>{hub?CAREER_HUBS[hub].title:'Your next move'}</h1>
        <div className={s.row}>
          <button className={s.pill} onClick={()=>onOpenPassport()}><span className={s.ring} style={{background:'conic-gradient(var(--eiq-action) '+pct+'%,var(--eiq-border) 0)'}}/>Passport {pct}%</button>
          <button className={s.pill} onClick={()=>onOpenTracker('saved')}><Bookmark size={16}/> {saved.size} saved</button>
          <Link className={s.jobGuide} href="/job-guide-2027">How to get a job in 2027? <ArrowUpRight size={17}/></Link>
          {hub&&<Link href="/?tab=dashboard">All opportunities</Link>}
        </div>
      </div>
      <div className={s.art} aria-hidden="true"><CareerHubHeroVector hub={hub||'freshers'}/></div>
    </header>
    {top&&<button className={s.notice} title={top.description} onClick={()=>top.targetOpportunityId?onInspectOpportunity(top.targetOpportunityId):top.targetPassportSection?onOpenPassport(top.targetPassportSection):onOpenTracker('applications')}>
      <Clock3 size={17}/>{top.title}<ArrowUpRight size={16}/>
    </button>}
    <section aria-label="Filter opportunities" className={s.toolbar} onChangeCapture={()=>show(12)}>
      <label><Search size={18}/><input type="search" aria-label="Search opportunities" placeholder="Role, company, city or skill" value={query} onChange={e=>search(e.target.value)}/></label>
      <select aria-label="Category" value={category} onChange={e=>chooseCategory(e.target.value)}><option value="">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
      <select aria-label="Work mode" value={mode} onChange={e=>chooseMode(e.target.value)}><option value="">All work modes</option>{[...new Set(published.filter(o=>!o.workModeUnspecified).map(o=>o.workMode).filter(Boolean))].map(m=><option key={m}>{m}</option>)}</select>
      <select aria-label="Sort opportunities" value={order} onChange={e=>sort(e.target.value)}><option value="fit">Best fit first</option><option value="date">Deadline first</option><option value="az">Title A–Z</option></select>
    </section>
    <div className={s.row}>
      <button className={s.pill} aria-pressed={eligibleOnly} onClick={()=>{show(12);onToggleEligible()}}><GuideSymbol size={16}/>Eligible only · {profile.academicStage || profile.degree?.trim() || profile.graduationYear ? eligibleRows.length : 'Set up Passport'}</button>
      <button className={s.pill} aria-pressed={soon} onClick={()=>{show(12);toggleSoon(!soon)}}><CalendarDays size={16}/>Closing in 7 days</button>
      <select className={s.pill} aria-label="Experience required" value={experience} onChange={e=>{setExperience(e.target.value);show(12)}}>
        <option value="all">All experience</option>
        <option value="student">Student &amp; fresher roles</option>
        <option value="12">Requires up to 1 year</option>
        <option value="24">Requires up to 2 years</option>
      </select>
      {(feedCount>0 || direct)&&<button className={s.pill} aria-pressed={direct} onClick={()=>{show(12);setDirect(!direct)}}>Employer feed · {feedCount}</button>}
      {(experience!=='all'||direct||eligibleOnly||soon||mode||category||text||order!=='fit'||hub)&&<button onClick={reset}>Clear filters</button>}
      {eligibleOnly&&hidden.size>0&&<button onClick={onRestore}>Restore hidden ({hidden.size})</button>}
      <button onClick={()=>onOpenRadar()}>Advanced filters</button>
      <small aria-live="polite">{isCatalogueLoading?'Loading…':rows.length+' of '+data.length}</small>
    </div>
    {feedLoading&&<small role="status">Checking employer boards…</small>}
    {direct&&<p className="text-sm">Student roles and jobs requiring up to 2 years of experience. Automatically imported. Confirm the details on the employer’s site.</p>}
    {(isOffline||catalogueError)&&<div role="status">Catalogue updates unavailable. <button onClick={onRetryCatalogue}>Retry</button></div>}
    {eligibleOnly&&<p>You match the requirements we could check. Confirm any unlisted conditions with the employer.</p>}
    <section className={ui.grid} aria-label="Opportunities" aria-busy={isCatalogueLoading||isCatalogueRefreshing}>

    {rows.slice(0,limit).map(({o,check,deadline,rank})=>{
      const marked=saved.has(o.id);
      const reward=rewardFor(o);
      const experienceText=experienceLabel(o);
      const days=deadline.daysRemaining;
      const urgent=!deadline.isExpired && days!==null && days>=0 && days<=7;
      return <article key={o.id} className={ui.card} data-tone={o.category}>
        <header><Identity record={o}/>
          <button className={ui.save} aria-label={(marked?'Unsave ':'Save ')+o.title} aria-pressed={marked} onClick={()=>onBookmark(o,marked)}><Bookmark size={20} fill={marked?'currentColor':'none'}/></button>
        </header>
        <h2><button onClick={()=>onInspectOpportunity(o.id)}>{o.title}</button></h2>
        {placeFor(o) && <p><MapPin size={16}/>{placeFor(o)}</p>}
        <Tags record={o} compact/>
        {experienceText && <p><Clock3 size={16}/><span><strong>Experience</strong> · {experienceText}</span></p>}
        <div className={ui.terms}>
          {reward ? <strong>{reward}</strong> : o.category==='Scholarships' ? <span>See award guidelines</span> : null}
          <div><CalendarDays size={16}/>{deadline.label}
            {urgent && <b>{days===0?'Today':days===1?'1 day left':days+' days left'}</b>}
          </div>
        </div>
        <footer>
          <button className={ui.inspect} onClick={()=>onInspectOpportunity(o.id)}>Check details<ArrowUpRight size={17}/></button>
          {!deadline.isExpired && rank!==2 && <span title={check.headlineReason} data-rank={rank}>
            {rank===0&&<CheckCircle2 size={15}/>}{['Likely eligible','Confirm fit','','Possible mismatch'][rank]}
          </span>}
          {eligibleOnly&&<button aria-label={'Hide '+o.title} onClick={()=>onHide(o.id)}><EyeOff size={16}/></button>}
        </footer>
      </article>
    })}
    </section>
    {!rows.length&&!feedLoading&&!isCatalogueLoading&&!catalogueError&&<div className={s.empty}>
      <h2>{eligibleOnly?'No confirmed matches with these filters':'No opportunities found'}</h2>
      {eligibleOnly&&pct<100&&<button onClick={()=>onOpenPassport()}>Complete Passport</button>}
      <button onClick={reset}>Show all opportunities</button>
    </div>}
    {rows.length>limit&&<button className={s.more} onClick={()=>show(limit+12)}>Show more · {rows.length-limit} left</button>}
    <OtherBoards/>
  </div>
}
