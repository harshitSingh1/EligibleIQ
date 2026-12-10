'use client';
import React, { useState } from 'react';
import { ArrowRight, ArrowUpRight, Search, Bookmark, Briefcase, GraduationCap, Code2, FlaskConical, Landmark, Calendar, CheckCircle2 } from 'lucide-react';
import { type OpportunityRecord, type StudentProfile, type ApplicationStage, evaluateEligibility } from '@/lib/opportunities-data';
import { CATEGORY_PILLARS } from '@/lib/discovery/category-config';
import type { CategoryPillarId } from '@/lib/discovery/discovery-types';
import { isLivePublicRecord, VERIFIED_STATUSES } from '@/lib/catalogue/records';
import OpportunityUniverse from './home/OpportunityUniverse';

function homepageDeadline(deadline: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? Date.parse(deadline + 'T23:59:59+05:30') : NaN;
  const daysRemaining = Number.isFinite(date) ? Math.ceil((date - Date.now()) / 86400000) : null;
  return { daysRemaining, isExpired: Number.isFinite(date) && date < Date.now() };
}

export function selectCuratedHomepageOpportunities(
  opportunities: OpportunityRecord[],
  limit = 4
): OpportunityRecord[] {
  const seenKeys = new Set<string>();
  const validPublished = opportunities.filter((opp, idx) => {
    if (
      opp.status !== 'published' ||
      opp.isDemoData ||
      !opp.officialUrl ||
      opp.officialUrl.trim().length === 0
    ) {
      return false;
    }
    const dedupKey = opp.id || opp.slug || `${opp.title}-${idx}`;
    if (seenKeys.has(dedupKey)) return false;
    seenKeys.add(dedupKey);
    return true;
  });

  // Prioritize non-expired opportunities sorted by deadline proximity
  const withDeadlineEval = validPublished.map((opp) => ({
    opp,
    metrics: homepageDeadline(opp.deadline),
  }));

  const activeFirst = withDeadlineEval.sort((a, b) => {
    const aExpired = a.metrics.isExpired ? 1 : 0;
    const bExpired = b.metrics.isExpired ? 1 : 0;
    if (aExpired !== bExpired) return aExpired - bExpired;

    const aDays = a.metrics.daysRemaining ?? 999;
    const bDays = b.metrics.daysRemaining ?? 999;
    return aDays - bDays;
  });

  return activeFirst.filter(item => !item.metrics.isExpired).slice(0, limit).map((item) => item.opp);
}

export function derivePillarOpportunityCounts(
  opportunities: OpportunityRecord[]
): Record<Exclude<CategoryPillarId, 'all'>, number> {
  const counts: Record<Exclude<CategoryPillarId, 'all'>, number> = {
    career_experience: 0,
    financial_aid: 0,
    academic_research: 0,
    competitions_challenges: 0,
    government_exams: 0,
  };

  for (const opp of opportunities) {
    if (opp.status !== 'published' || opp.isDemoData) continue;
    for (const pillar of CATEGORY_PILLARS) {
      if (pillar.id === 'all') continue;
      if (pillar.categories.includes(opp.category)) {
        counts[pillar.id] = (counts[pillar.id] || 0) + 1;
      }
    }
  }

  return counts;
}


export interface EligibleIQHomepageProps {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  getAppStage: (oppId: string) => ApplicationStage | undefined;
  onUpdateStage: (oppId: string, stage: ApplicationStage | 'Remove') => void;
  onInspectOpportunity: (oppId: string) => void;
  onExploreOpportunities: (query?: string) => void;
  onSelectPillar: (pillar: Exclude<CategoryPillarId, 'all'>) => void;
  onOpenPassport: () => void;
  onOpenTracker: () => void;
  onOpenCollections: () => void;
  onOpenDashboard?: () => void;
}

export type MaukaLoopHomepageProps = EligibleIQHomepageProps;


const categories = [
  {label:'Jobs & internships', detail:'Make your first move', icon:Briefcase, pillar:'career_experience', tone:'violet'},
  {label:'Scholarships', detail:'Fund your ambition', icon:GraduationCap, pillar:'financial_aid', tone:'coral'},
  {label:'Hackathons & open source', detail:'Build something real', icon:Code2, pillar:'competitions_challenges', tone:'blue'},
  {label:'Research & fellowships', detail:'Go beyond the classroom', icon:FlaskConical, pillar:'academic_research', tone:'lilac'},
  {label:'Government opportunities', detail:'Explore public service', icon:Landmark, pillar:'government_exams', tone:'ivory'},
] as const;
const journey = ['Discover','Saved','Applied','Assessment','Outcome'];
export function EligibleIQHomepage({opportunities,profile,getAppStage,onUpdateStage,onInspectOpportunity,onExploreOpportunities,onSelectPillar,onOpenPassport,onOpenTracker,onOpenCollections}: EligibleIQHomepageProps) {
  const [query,setQuery] = useState('');
  const [degree,setDegree] = useState('unknown');
  const [year,setYear] = useState('unknown');
  const [skills,setSkills] = useState('unknown');
  const [step,setStep] = useState(0);
  const records = React.useMemo(() => opportunities.filter(o => isLivePublicRecord(o) && VERIFIED_STATUSES.some(v => v === o.verificationStatus) && Boolean(o.lastVerifiedAt && Number.isFinite(Date.parse(o.lastVerifiedAt)))), [opportunities]);
  const previews = React.useMemo(() => selectCuratedHomepageOpportunities(records,4),[records]);
  const exampleResult = degree === 'other' || year === 'other' || skills === 'no' ? 'Requirements not met' : degree === 'unknown' && year === 'unknown' && skills === 'unknown' ? 'Not evaluated' : degree === 'unknown' || year === 'unknown' || skills === 'unknown' ? 'Needs more information' : 'Eligible';
  return <div className="universe-home">
    <section className="uh-hero" aria-labelledby="uh-title">
      <div className="uh-hero-copy">
        <span className="uh-eyebrow"><span/> The opportunity universe</span>
        <h1 id="uh-title">Your next big thing is <em>out there.</em></h1>
        <p>Discover opportunities made for you. Before they disappear.</p>
        <form className="uh-search" role="search" onSubmit={e=>{e.preventDefault();onExploreOpportunities(query.trim());}}>
          <Search size={20} aria-hidden="true"/><input aria-label="Search opportunities" placeholder="Search internships, scholarships..." value={query} maxLength={120} onChange={e=>setQuery(e.target.value)}/><button type="submit" aria-label="Search"><ArrowRight size={21}/></button>
        </form>
        <div className="uh-actions"><button className="uh-primary" onClick={()=>onExploreOpportunities()}>Explore opportunities <ArrowUpRight size={18}/></button><button className="uh-secondary" onClick={onOpenPassport}>Find my matches</button></div>
        <a className="uh-scroll" href="#how-eligibleiq-works">Discover how it works <span aria-hidden="true">↓</span></a>
      </div>
      <OpportunityUniverse/>
      <div className="uh-hero-index" aria-hidden="true">01 / 05 · Explore your possibilities</div>
    </section>
    <section className="uh-section" id="opportunity-categories">
      <div className="uh-section-head"><div><span className="uh-eyebrow">01 / Discover</span><h2>Many paths.<br/><em>One universe.</em></h2></div><p>Choose a direction. See what is possible.</p></div>
      <div className="uh-bento">{categories.map(({label,detail,icon:Icon,pillar,tone})=><button key={pillar} className={'uh-category uh-'+tone} onClick={()=>onSelectPillar(pillar)}><span className="uh-category-art" aria-hidden="true"><Icon strokeWidth={1.2}/></span><span className="uh-cat-arrow"><ArrowUpRight size={22}/></span><span className="uh-cat-copy"><strong>{label}</strong><small>{detail}</small></span></button>)}</div>
    </section>
    <section className="uh-section" id="live-opportunities">
      <div className="uh-section-head"><div><span className="uh-eyebrow">02 / Explore</span><h2>Real opportunities.<br/><em>Real possibilities.</em></h2></div><button className="uh-secondary" onClick={()=>onExploreOpportunities()}>View catalogue <ArrowRight size={17}/></button></div>
      {previews.length ? <div className="uh-list">{previews.map(o=><article className="uh-listing" key={o.id}><div className="uh-listing-top"><span>{o.category}</span><button className="uh-icon" aria-label={getAppStage(o.id)==='Saved' ? 'Remove saved opportunity' : getAppStage(o.id) ? 'View tracked application' : 'Save opportunity'} aria-pressed={Boolean(getAppStage(o.id))} onClick={()=>{const stage=getAppStage(o.id); if(stage && stage!=='Saved') onOpenTracker(); else onUpdateStage(o.id,stage==='Saved'?'Remove':'Saved');}}><Bookmark size={20} fill={getAppStage(o.id)?'currentColor':'none'}/></button></div><h3><button onClick={()=>onInspectOpportunity(o.id)}>{o.title}</button></h3><p>{o.organization}</p><div className="uh-listing-meta"><span><Calendar size={16}/> {o.deadline || 'Not specified'}</span><span>{profile.onboardingCompleted ? evaluateEligibility(o,profile).status : 'Not evaluated'}</span></div><div className="uh-listing-bottom"><a href={o.officialUrl} target="_blank" rel="noopener noreferrer">Official source <ArrowUpRight size={15}/></a><button onClick={()=>onInspectOpportunity(o.id)}>View details <ArrowRight size={16}/></button></div></article>)}</div>:<div className="uh-empty"><p>No verified listings to preview right now. Open Discover to check the catalogue.</p><button className="uh-secondary" onClick={()=>onExploreOpportunities()}>Open Discover</button></div>}
    </section>
    <section className="uh-section uh-story" id="how-eligibleiq-works">
      <div className="uh-story-copy"><span className="uh-eyebrow">03 / Understand</span><h2>Know where<br/>you <em>stand.</em></h2><p>Eligibility should never be a guessing game. Try an example, then build your own Passport.</p><button className="uh-primary" onClick={onOpenPassport}>Build my Passport <ArrowUpRight size={18}/></button></div>
      <div className="uh-demo"><span className="uh-eyebrow">Illustrative example · not a live listing</span><h3>Sample technology internship</h3><p>Example requirements: engineering degree, 2027 graduation and Python.</p><div className="uh-fields">
        <label>Degree<select value={degree} onChange={e=>setDegree(e.target.value)}><option value="unknown">Select degree</option><option value="engineering">Engineering</option><option value="other">Other degree</option></select></label>
        <label>Graduation<select value={year} onChange={e=>setYear(e.target.value)}><option value="unknown">Select year</option><option value="2027">2027</option><option value="other">Another year</option></select></label>
        <label>Python<select value={skills} onChange={e=>setSkills(e.target.value)}><option value="unknown">Select skill level</option><option value="yes">I know Python</option><option value="no">Not yet</option></select></label>
      </div><div className="uh-result" aria-live="polite"><CheckCircle2 size={25}/><div><small>Example result</small><strong>{exampleResult}</strong></div></div></div>
    </section>
    <section className="uh-section"><div className="uh-section-head"><div><span className="uh-eyebrow">04 / Prepare</span><h2>Before the<br/><em>window closes.</em></h2></div><p>Keep the dates that matter in sight.</p></div><div className="uh-timeline">{['Opening announced','Application window','Deadline','Next cycle'].map((label,i)=><div key={label}><span className="uh-time-dot">{i+1}</span><strong>{label}</strong><small>{['Check official notice','Prepare and apply','Confirm final date','Wait for official announcement'][i]}</small></div>)}</div><p className="uh-note">Illustrative application lifecycle. Dates depend on the official source.</p><button className="uh-secondary" onClick={onOpenTracker}>Open tracker <ArrowRight size={16}/></button></section>
    <section className="uh-section uh-story uh-journey"><div className="uh-story-copy"><span className="uh-eyebrow">05 / Act</span><h2>Small steps.<br/><em>Big things.</em></h2><p>Give every opportunity a next step, from the first discovery to the final outcome.</p><button className="uh-primary" onClick={onOpenTracker}>My tracker <ArrowUpRight size={18}/></button><button className="uh-text-button" onClick={onOpenCollections}>View saved collections</button></div><div className="uh-demo"><span className="uh-eyebrow">Interactive tracker preview</span><h3>{journey[step]}</h3><div className="uh-progress">{journey.map((label,i)=><button key={label} aria-pressed={step===i} onClick={()=>setStep(i)} className={step===i?'active':''}><span>{i+1}</span>{label}</button>)}</div><p aria-live="polite">{['Find an opportunity worth exploring.','Keep it in your collection.','Record your application progress.','Prepare for the next assessment.','Record the outcome and move forward.'][step]}</p></div></section>
    <section className="uh-final"><div className="uh-final-orbit" aria-hidden="true"/><span className="uh-eyebrow">Never find out too late</span><h2>Your future<br/><em>won&apos;t wait.</em></h2><button className="uh-primary" onClick={()=>onExploreOpportunities()}>Start discovering <ArrowUpRight size={18}/></button></section>
    <footer className="uh-footer"><strong>EligibleIQ</strong><span>The right opportunity. At the right time.</span><button onClick={()=>onExploreOpportunities()}>Discover <ArrowRight size={15}/></button></footer>
  </div>;
}
export const MaukaLoopHomepage = EligibleIQHomepage;
export default EligibleIQHomepage;
