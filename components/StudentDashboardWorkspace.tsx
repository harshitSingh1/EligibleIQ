'use client';

import Link from 'next/link';
import {useState,useMemo} from 'react';
import {Bookmark,CalendarDays,Search,Sparkles,ArrowUpRight,EyeOff,Compass,MapPin,CheckCircle2,Clock3} from 'lucide-react';
import {getDeadlineMetrics,type OpportunityRecord,type StudentProfile,type TrackedApplication} from '@/lib/opportunities-data';
import {type PassportSectionId,calculatePassportCompleteness,evaluateHardOpportunityEligibility} from '@/lib/passport/passport-engine';
import {getCanonicalPublishedOpportunities,selectPriorityActions} from '@/lib/dashboard/dashboard-selectors';
import type {PersonalReminder} from '@/lib/tracker/tracker-calendar-engine';
import {CAREER_HUBS,matchesCareerHub,type CareerHubId} from '@/lib/discovery/career-hubs';
import {uniqueListings} from '@/lib/discovery/hub-planner';
import {CareerHubHeroVector} from './career/CareerHubIllustrations';
import s from './StudentBrowse.module.css';

export interface StudentDashboardWorkspaceProps {
  opportunities: OpportunityRecord[];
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
  profile,opportunities,applications,eligibleOnly,onToggleEligible,onOpenPassport,onOpenTracker,
  onInspectOpportunity,onBookmark,onHide,onRestore,initialHub,isCatalogueLoading,isCatalogueRefreshing,
  catalogueError,isOffline,onRetryCatalogue,onOpenRadar
}:StudentDashboardWorkspaceProps){
  const [query,search]=useState('');
  const [category,chooseCategory]=useState('');
  const [mode,chooseMode]=useState('');
  const [order,sort]=useState('fit');
  const [soon,toggleSoon]=useState(false);
  const [limit,show]=useState(12);
  const hub=initialHub && Object.hasOwn(CAREER_HUBS,initialHub)?initialHub as CareerHubId:null;
  const pct=calculatePassportCompleteness(profile).overallPercentage;
  const published=useMemo(()=>uniqueListings(getCanonicalPublishedOpportunities(opportunities)),[opportunities]);
  const top=useMemo(()=>selectPriorityActions({opportunities:published,applications,profile,maxActions:1})[0],[published,applications,profile]);
  const data=useMemo(()=>published.map(o=>{
    const check=evaluateHardOpportunityEligibility(o,profile);
    const deadline=getDeadlineMetrics(o.deadline);
    const rank={eligible:0,more_information_needed:1,not_evaluated:2,potential_mismatch:3}[check.outcome];
    const date=Date.parse(o.deadline);
    return {o,check,deadline,rank,date:Number.isFinite(date)?date:Infinity};
  }),[published,profile]);
  const categories=[...new Set(published.map(o=>o.category))].sort();
  const saved=new Set(applications.filter(a=>a.isSavedBookmark!==false).map(a=>a.opportunityId));
  const hidden=new Set(profile.hiddenOpportunityIds??[]);
  const text=query.trim().toLowerCase();
  const matches=data.filter(x=>x.rank===0&&!x.deadline.isExpired&&!hidden.has(x.o.id));
  const filtered=data.filter(({o,deadline,date})=>
    (!hub||matchesCareerHub(o,hub))&&(!category||o.category===category)&&(!mode||o.workMode===mode)&&
    (!soon||Number.isFinite(date)&&!deadline.isExpired&&deadline.daysRemaining!==null&&deadline.daysRemaining<=7)&&
    (!text||[o.title,o.organization,o.location,o.category,o.requiredExam,...o.requiredSkills??[]].join(' ').toLowerCase().includes(text)));
  const eligibleIds=new Set(matches.map(x=>x.o.id));
  const eligibleRows=filtered.filter(x=>eligibleIds.has(x.o.id));
  const rows=(eligibleOnly?eligibleRows:filtered)
    .sort((a,b)=>Number(a.deadline.isExpired)-Number(b.deadline.isExpired)||
      (order==='az'?a.o.title.localeCompare(b.o.title):order==='fit'?a.rank-b.rank:0)||a.date-b.date);
  function reset(){
    search('');chooseCategory('');chooseMode('');sort('fit');toggleSoon(false);show(12);
    if(hub)window.location.assign('/?tab=dashboard');
    else if(eligibleOnly)onToggleEligible();
  }
  return <div className={s.page} data-testid="student-dashboard-workspace">
    <header className={s.hero}>
      <div>
        <span className={s.kicker}><Compass size={16}/> Dashboard {profile.academicStage&&' · '+profile.academicStage}</span>
        <h1>{hub?CAREER_HUBS[hub].title:'Opportunities'}</h1>
        <div className={s.row}>
          <button className={s.pill} onClick={()=>onOpenPassport()}><span className={s.ring} style={{background:'conic-gradient(var(--eiq-action) '+pct+'%,var(--eiq-border) 0)'}}/>Passport {pct}%</button>
          <button onClick={()=>onOpenTracker('saved')}><Bookmark size={16}/> {saved.size} saved</button>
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
      <select aria-label="Work mode" value={mode} onChange={e=>chooseMode(e.target.value)}><option value="">All work modes</option>{[...new Set(published.map(o=>o.workMode).filter(Boolean))].map(m=><option key={m}>{m}</option>)}</select>
      <select aria-label="Sort opportunities" value={order} onChange={e=>sort(e.target.value)}><option value="fit">Best fit first</option><option value="date">Deadline first</option><option value="az">Title A–Z</option></select>
    </section>
    <div className={s.row}>
      <button className={s.pill} aria-pressed={eligibleOnly} onClick={()=>{show(12);onToggleEligible()}}><Sparkles size={16}/>Eligible only · {eligibleRows.length}</button>
      <button className={s.pill} aria-pressed={soon} onClick={()=>{show(12);toggleSoon(!soon)}}><CalendarDays size={16}/>Closing in 7 days</button>
      {(eligibleOnly||soon||mode||category||text||order!=='fit'||hub)&&<button onClick={reset}>Clear filters</button>}
      {eligibleOnly&&hidden.size>0&&<button onClick={onRestore}>Restore hidden ({hidden.size})</button>}
      <button onClick={()=>onOpenRadar()}>Advanced filters</button>
      <small aria-live="polite">{isCatalogueLoading?'Loading…':rows.length+' of '+data.length}</small>
    </div>
    {(isOffline||catalogueError)&&<div role="status">Catalogue updates unavailable. <button onClick={onRetryCatalogue}>Retry</button></div>}
    {eligibleOnly&&<p>Based on your Passport and published requirements. Confirm eligibility in the official notice.</p>}
    <section className={s.grid} aria-label="Opportunities" aria-busy={isCatalogueLoading||isCatalogueRefreshing}>
      {rows.slice(0,limit).map(({o,check,deadline,rank})=>{
        const marked=saved.has(o.id);
        const label=deadline.isExpired?'Closed':['Likely eligible','Check details','Add profile details','Possible mismatch'][rank];
        return <article key={o.id} className={s.card} data-tone={categories.indexOf(o.category)%4}>
          <div className={s.row}><span className={s.tile} aria-hidden="true">{o.organization.slice(0,2).toUpperCase()}</span>
            <div className={s.org}><strong>{o.organization}</strong><small>{o.category}</small></div>
            <button aria-label={(marked?'Unsave ':'Save ')+o.title} aria-pressed={marked} onClick={()=>onBookmark(o,marked)}><Bookmark size={20} fill={marked?'currentColor':'none'}/></button>
          </div>
          <h2><button onClick={()=>onInspectOpportunity(o.id)}>{o.title}<ArrowUpRight size={17}/></button></h2>
          <p><MapPin size={15}/> {[...new Set([o.location?.toLowerCase().includes(o.workMode?.toLowerCase())?'':o.workMode,o.location].filter(Boolean))].join(' · ')}</p>
          {o.compensation&&o.compensation!=='Not specified'&&<strong>{o.compensation}</strong>}
          <div className={s.bottom}>
            <button className={s.badge} title={check.headlineReason} onClick={()=>onInspectOpportunity(o.id)}>{rank===0&&!deadline.isExpired&&<CheckCircle2 size={14}/>}{label}</button>
            <small><CalendarDays size={14}/>{o.deadline}</small>
            {eligibleOnly&&<button aria-label={'Hide '+o.title} onClick={()=>onHide(o.id)}><EyeOff size={16}/></button>}
          </div>
        </article>
      })}
    </section>
    {!rows.length&&!isCatalogueLoading&&!catalogueError&&<div className={s.empty}>
      <h2>{eligibleOnly?'No confirmed matches with these filters':'No opportunities found'}</h2>
      {eligibleOnly&&pct<100&&<button onClick={()=>onOpenPassport()}>Complete Passport</button>}
      <button onClick={reset}>Show all opportunities</button>
    </div>}
    {rows.length>limit&&<button className={s.more} onClick={()=>show(limit+12)}>Show more · {rows.length-limit} left</button>}
  </div>
}
