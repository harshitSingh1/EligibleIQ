'use client';

import {useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ArrowUpRight,BadgeCheck,BookOpen,Building2,CalendarCheck,ExternalLink,MapPin,Search,RotateCcw} from 'lucide-react';
import {DirectoryHeroVector} from './DirectoryIllustrations';
import {CAREER_HUBS} from '@/lib/discovery/career-hubs';
import type {RecurringProgram} from '@/lib/discovery/program-directory';
import type {PublicOrganizationProfileView} from '@/lib/organizations/organization-engine';
import s from '../StudentBrowse.module.css';
import {Mark,Impact} from './GuideTools';
import p from './Institutions.module.css';

type Guide=Pick<RecurringProgram,'slug'|'hub'|'categoryLabel'|'aliases'|'name'|'url'|'geography'>&{open?:boolean};
export type Provider={name:string;programs:Guide[]};
type Partner=Pick<PublicOrganizationProfileView,'id'|'displayName'|'slug'|'organizationType'|'industryDomain'|'publicLocation'|'description'>;
type Props={
  providers:readonly {name:string;programs:readonly Guide[]}[];
  organizations:readonly Partner[];
  organizationsAvailable:boolean;
  catalogueAvailable?:boolean;
};

function ProgramRow({guide}:{guide:Guide}){
  return <div className={p.program}>
    <Link prefetch={false} href={'/programs/'+guide.slug}>
      {guide.name}{guide.open&&<span className={p.open}>Open</span>}
    </Link>
    <a href={guide.url} target="_blank" rel="noopener noreferrer" aria-label={'Official site for '+guide.name} title="Official site">
      <ExternalLink size={16}/>
    </a>
  </div>;
}

export default function InstitutionsDirectoryClient({providers,organizations,organizationsAvailable,catalogueAvailable=true}:Props){
  const router=useRouter();
  const [query,search]=useState('');
  const [hub,changeHub]=useState('');
  const [region,changeRegion]=useState('');
  const [live,onlyOpen]=useState(false);
  const [verified,partnersOnly]=useState(providers.length===0);
  const [limit,show]=useState(12);
  const needle=query.trim().toLowerCase();
  const hubs=[...new Set(providers.flatMap(a=>a.programs.map(g=>g.hub)))].sort();
  const regions=[...new Set(providers.flatMap(a=>a.programs.map(g=>g.geography)).filter(Boolean))];
  const matches=(...fields:string[])=>fields.join(' ').toLowerCase().includes(needle);
  const list=providers.map(({name,programs})=>{
    const guides=programs.filter(g=>(!hub||hub===g.hub)&&(!region||region===g.geography)&&
      (!live||g.open)&&matches(name,g.name,g.categoryLabel,CAREER_HUBS[g.hub].title,g.geography||'',...g.aliases))
      .sort((a,b)=>Number(!!b.open)-Number(!!a.open)||a.name.localeCompare(b.name));
    return {name,guides,open:guides.some(g=>g.open)};
  }).filter(a=>a.guides.length).sort((a,b)=>Number(b.open)-Number(a.open)||a.name.localeCompare(b.name));
  const partners=organizations.filter(o=>matches(o.displayName,o.publicLocation,o.organizationType,o.industryDomain,o.description));
  const count=verified?partners.length:list.length;
  function reset(){
    search('');changeHub('');changeRegion('');onlyOpen(false);show(12);
  }
  function switchView(value:boolean){
    if(value===verified)return;
    partnersOnly(value);changeHub('');changeRegion('');onlyOpen(false);show(12);
  }
  return <div className={s.page+' '+p.directory}>
    <header className={s.hero}>
      <div>
        <span className={s.kicker}><Building2 size={17}/> Student directory</span>
        <h1>Company Programs</h1>
        <Impact hub="all"/>
        <div className={s.row}>
          <button aria-pressed={!verified} className={s.pill} onClick={()=>switchView(false)}><BookOpen size={16}/>Program providers · {providers.length}</button>
          <button aria-pressed={verified} className={s.pill} onClick={()=>switchView(true)}><BadgeCheck size={16}/>Verified partners{organizationsAvailable?' · '+organizations.length:''}</button>
        </div>
      </div>
      <div className={s.art} aria-hidden="true"><DirectoryHeroVector variant="institutions"/></div>
    </header>
    <div className={s.toolbar} onChangeCapture={()=>show(12)}>
      <label><Search size={18}/><input type="search" aria-label="Search directory"
        placeholder={verified?'Name, industry or city':'Company, program or keyword'} value={query} onChange={e=>search(e.target.value)}/></label>
      {!verified&&<>
        <select aria-label="Program category" value={hub} onChange={e=>changeHub(e.target.value)}>
          <option value="">All categories</option>
          {hubs.map(h=><option key={h} value={h}>{CAREER_HUBS[h].title}</option>)}
        </select>
        <select aria-label="Program region" value={region} onChange={e=>changeRegion(e.target.value)}>
          <option value="">All regions</option>
          {regions.map(r=><option key={r}>{r}</option>)}
        </select>
        <button className={s.pill} aria-pressed={live} onClick={()=>{onlyOpen(!live);show(12)}}><CalendarCheck size={16}/>Open now</button>
      </>}
    </div>
    <div className={s.row}>
      {(needle||hub||region||live)&&<strong aria-live="polite">{count} {count===1?'result':'results'}</strong>}
      {(needle||hub||region||live)&&<button onClick={reset}><RotateCcw size={14}/>Clear filters</button>}
      {verified?<Link href="/organizations">For organizations <ArrowUpRight size={15}/></Link>:
        <small>Editorial directory · Inclusion does not imply a partnership.</small>}
    </div>
    {(!organizationsAvailable||(!verified&&!catalogueAvailable))&&<div role="status">
      {!organizationsAvailable&&'Organization directory temporarily unavailable. '}
      {!verified&&!catalogueAvailable&&'Some opening dates could not be checked. '}
      <button onClick={()=>router.refresh()}>Retry</button>
    </div>}
    {!count&&(!verified||organizationsAvailable)&&<div className={s.empty}>
      <h2>{verified&&!organizations.length?'No verified organization profiles are available yet':live?'No confirmed open programs match':'No matches found'}</h2>
      <button onClick={()=>{reset();switchView(false)}}>Browse all providers</button>
    </div>}
    <div className={s.grid}>
      {verified?partners.slice(0,limit).map(org=>
        <Link className={s.card} prefetch={false} data-tone="3" key={org.id} href={'/organizations/'+encodeURIComponent(org.slug)}>
          <div className={s.row}><span className={s.tile}><BadgeCheck/></span><span className={s.org}>Registered partner</span><ArrowUpRight size={18}/></div>
          <h2>{org.displayName}</h2><p>{[...new Set([org.industryDomain,org.organizationType].filter(Boolean))].join(' · ')}</p>
          {org.publicLocation&&<small><MapPin size={14}/>{org.publicLocation}</small>}
        </Link>
      ):list.slice(0,limit).map(({name,guides})=>{
        const categories=[...new Set(guides.map(g=>CAREER_HUBS[g.hub].title))];
        return <article key={name} className={s.card} data-tone={name.charCodeAt(0)%4}>
          <div className={s.row}>
            <span className={s.tile} aria-hidden="true"><Mark url={guides[0].url} hub={guides[0].hub}/></span>
            <div className={s.org}><h2>{name}</h2><small>{categories.join(' · ')}</small></div>
          </div>
          <div>
            {guides.slice(0,2).map(g=><ProgramRow key={g.slug} guide={g}/>)}
            {guides.length>2&&<details key={guides.map(g=>g.slug).join(',')}>
              <summary>+ {guides.length-2} more</summary>
              {guides.slice(2).map(g=><ProgramRow key={g.slug} guide={g}/>)}
            </details>}
          </div>
        </article>;
      })}
    </div>
    {count>limit&&<button className={s.more} onClick={()=>show(limit+12)}>Show more · {count-limit} left</button>}
  </div>;
}
