'use client';
import {useMemo,useState} from 'react';
import {Bookmark,ArrowRight,CheckCircle2,AlertCircle,HelpCircle} from 'lucide-react';
import {buildUnifiedOpportunityRecommendations} from '@/lib/passport/eligibility-recommendation-engine';
import {verifiedExplorerRecords} from '@/lib/discovery/student-pathways';
import type {OpportunityRecord,StudentProfile,TrackedApplication} from '@/lib/opportunities-data';
import styles from './StudentWorkspaceD04.module.css';

type Props={opportunities:OpportunityRecord[];profile:StudentProfile;applications:TrackedApplication[];loading:boolean;error:string|null;onInspect:(id:string)=>void;onPassport:()=>void;onDiscover:()=>void;onBookmark:(id:string)=>void;onUnsave:(id:string)=>void};
const views=[{id:'eligibleAndRelevant',label:'Best matches'},{id:'eligibleLowerRelevance',label:'Other eligible'},{id:'moreInformationNeeded',label:'Needs checking'},{id:'potentialMismatch',label:'Requirements not met'}] as const;
export default function MyMatchesWorkspace({opportunities,profile,applications,loading,error,onInspect,onPassport,onDiscover,onBookmark,onUnsave}:Props){
 const [view,setView]=useState<typeof views[number]['id']>('eligibleAndRelevant');
 const [query,setQuery]=useState('');
 const [limit,setLimit]=useState(12);
 const result=useMemo(()=>buildUnifiedOpportunityRecommendations({opportunities:verifiedExplorerRecords(opportunities),profile,applications,hiddenOpportunityIds:profile.hiddenOpportunityIds||[]}),[opportunities,profile,applications]);
 const items=result.groups[view].filter(r=>[r.opp.title,r.opp.organization,r.opp.category].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 return <div className={'student-journey '+styles.workspace} data-testid="my-matches-workspace">
 <header className={styles.hero}><div><small>My Matches</small><h1>Find what <em>fits you.</em></h1><p>See why each opportunity matches your Passport, and what still needs checking.</p><button type="button" className={styles.action} onClick={onPassport}>Update Passport <ArrowRight size={18}/></button></div><div className={styles.matchArt} aria-hidden="true"><svg viewBox="0 0 240 160"><path d="M30 50L120 90L210 30M120 90L198 132" stroke="#7955ff" strokeWidth="3" strokeDasharray="5 5" fill="none"/><rect x="6" y="24" width="65" height="52" rx="14" fill="#dcebff"/><rect x="84" y="55" width="76" height="76" rx="20" fill="#643cff"/><path d="M105 93L118 106L141 78" fill="none" stroke="white" strokeWidth="7" strokeLinecap="round"/><rect x="179" y="7" width="54" height="48" rx="13" fill="#ffe2ec"/><rect x="172" y="109" width="60" height="44" rx="12" fill="#ffc857"/></svg></div></header>
 {loading?<p role="status">Loading opportunities…</p>:error?<p role="alert">Catalogue temporarily unavailable. {error}</p>:<>
 {result.profileCompletenessMessage&&<div className={styles.notice}>{result.profileCompletenessMessage} <button type="button" onClick={onPassport}>Complete Passport</button></div>}
 <div className={styles.tabs} role="group" aria-label="Eligibility match groups">{views.map(v=><button type="button" key={v.id} aria-pressed={view===v.id} onClick={()=>{setView(v.id);setLimit(12);}}>{v.label} <span>{result.groups[v.id].length}</span></button>)}</div>
 <label className={styles.search}>Search matches<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(12);}} placeholder="Search roles or organizations"/></label>
 {items.length===0?<div className={styles.empty}><h2>No matching openings in this view</h2><p>{result.totalEvaluated===0?'No verified open opportunities are available right now.':'Try another match group or clear your search.'}</p><button type="button" onClick={onDiscover}>Explore opportunities ↗</button></div>:<div className={styles.cards}>{items.slice(0,limit).map(r=>{const o=r.opp;const saved=applications.some(a=>a.opportunityId===o.id&&(a.isSavedBookmark===true||(a.isSavedBookmark===undefined&&a.stage==='Saved')));return <article className={styles.card} key={o.id}><div className={styles.cardTop}><small>{o.category} · {o.organization}</small><button type="button" aria-pressed={saved} aria-label={(saved?'Unsave ':'Save ')+o.title} onClick={()=>saved?onUnsave(o.id):onBookmark(o.id)}><Bookmark size={20} fill={saved?'currentColor':'none'}/></button></div><h2>{o.title}</h2><p>{o.deadline||'Deadline not specified'}</p><strong>{r.eligibilityOutcome==='eligible'?'Matches recorded requirements':r.eligibilityOutcome==='potential_mismatch'?'Requirements not met':'Needs confirmation'}</strong>
 <ul className={styles.reasons}>{r.matchingReasons.slice(0,2).map((v,i)=><li key={'m'+i}><CheckCircle2 size={17}/>{v}</li>)}{r.mismatchReasons.slice(0,2).map((v,i)=><li key={'f'+i}><AlertCircle size={17}/>{v}</li>)}{r.missingInformationReasons.slice(0,2).map((v,i)=><li key={'u'+i}><HelpCircle size={17}/>{v}</li>)}</ul><button className={styles.detail} type="button" onClick={()=>onInspect(o.id)}>View full eligibility <ArrowRight size={17}/></button></article>})}</div>}
 {items.length>limit&&<button type="button" className={styles.action} onClick={()=>setLimit(n=>n+12)}>Show more</button>}
 <p className={styles.note}>Matches use published requirements and your self-reported Passport. They are not selection probabilities or guarantees.</p></>}
 </div>;
}
