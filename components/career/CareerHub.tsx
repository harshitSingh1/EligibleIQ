'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ArrowRight, Briefcase, GraduationCap, Landmark, Search, CalendarDays } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { CAREER_HUBS, HUB_DEGREES, matchesHubDegree, type CareerHubId, type HubDegree } from '@/lib/discovery/career-hubs';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import styles from './CareerHub.module.css';

export default function CareerHub({ hub, openings, unavailable }: { hub: CareerHubId; openings: OpportunityRecord[]; unavailable: boolean }) {
  const config = CAREER_HUBS[hub];
  const [degree, setDegree] = useState<HubDegree | 'All'>('All');
  const [query, setQuery] = useState('');
  const [exam, setExam] = useState('All');
  const exams = Array.from(new Set(openings.map(o => o.requiredExam).filter(x => x && x !== 'None'))).sort();
  const filtered = openings.filter(o => (degree === 'All' || matchesHubDegree(o, degree)) &&
    (exam === 'All' || o.requiredExam === exam) &&
    [o.title,o.organization,o.classification,o.requiredExam,...(o.requiredSkills || [])].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const Icon = hub === 'freshers' ? Briefcase : hub === 'exam-to-career' ? GraduationCap : Landmark;
  return <div className={styles.shell} data-hub={hub}>
    <header className={styles.header}><Link href="/" aria-label="EligibleIQ home"><BrandLogo size="md" showWordmark /></Link><div><Link href="/?tab=discover">Explore all</Link><ThemeToggle /></div></header>
    <main className={styles.main}>
      <nav aria-label="Career hubs" className={styles.tabs}>{(Object.keys(CAREER_HUBS) as CareerHubId[]).map(id => <Link key={id} href={'/careers/'+id} aria-current={hub===id?'page':undefined}>{CAREER_HUBS[id].title}</Link>)}</nav>
      <section className={styles.hero}>
        <div><p className={styles.kicker}>{config.title}</p><h1>{config.accent}</h1><p>{config.intro}</p><a className={styles.primary} href="#openings">Explore openings <ArrowRight size={20}/></a></div>
        <div className={styles.art} aria-hidden="true"><div className={styles.orbit}/><div className={styles.tile}><Icon size={100} strokeWidth={1.3}/></div><div className={styles.spark}>✦</div><div className={styles.artLabel}>{hub==='freshers'?'Start':hub==='exam-to-career'?'Qualify':'Serve'}</div></div>
      </section>
      <section className={styles.section} aria-labelledby="guides-title"><div className={styles.sectionHead}><h2 id="guides-title">Know your <em>options.</em></h2><p>Official career resources, not live vacancy announcements.</p></div>
        <div className={styles.guides}>{config.guides.map((guide,i)=><a className={styles.guide} key={guide.title} href={guide.url} target="_blank" rel="noopener noreferrer"><span className={styles.guideIndex}>0{i+1}</span><small>{guide.tag}</small><h3>{guide.title}</h3><p>{guide.subtitle}</p><ArrowUpRight size={23}/></a>)}</div>
      </section>
      <section className={styles.section} id="openings" aria-labelledby="openings-title"><div className={styles.sectionHead}><h2 id="openings-title">Verified <em>openings.</em></h2><Link href={'/?tab=discover&category='+encodeURIComponent(config.category)}>Advanced discovery <ArrowUpRight size={16}/></Link></div>
        <div className={styles.filters}><label className={styles.search}><Search size={20}/><input type="search" placeholder="Search roles or organizations" aria-label="Search hub openings" value={query} onChange={e=>setQuery(e.target.value)} /></label>{hub==='exam-to-career'&&<label className={styles.exam}>Exam <select value={exam} onChange={e=>setExam(e.target.value)}><option value="All">All exams</option>{exams.map(x=><option key={x}>{x}</option>)}</select></label>}<div className={styles.degrees} aria-label="Degree filter">{(['All',...HUB_DEGREES] as const).map(d=><button key={d} type="button" aria-pressed={degree===d} onClick={()=>setDegree(d)}>{d==='All'?'All degrees':d}</button>)}</div></div>
        {unavailable?<div className={styles.empty} role="status"><h3>Catalogue temporarily unavailable</h3><p>Use the official career resources above while we reconnect.</p></div>:filtered.length===0?<div className={styles.empty} role="status"><h3>{openings.length?'No openings match these filters':'No verified openings right now'}</h3><p>{openings.length?'Try another degree, exam or search.':'Explore the official pathways above for future announcements.'}</p>{openings.length>0&&<button onClick={()=>{setDegree('All');setQuery('');setExam('All');}}>Clear filters</button>}</div>:<><p className={styles.count} role="status">{filtered.length} matching openings</p><div className={styles.list}>{filtered.map(o=><article key={o.id}><small>{o.organization}</small><h3><Link href={'/opportunities/'+encodeURIComponent(o.slug||o.id)}>{o.title}</Link></h3><p>{o.summary}</p><div className={styles.meta}><span><CalendarDays size={16}/> {o.deadline}</span>{o.requiredExam && o.requiredExam!=='None'&&<span>{o.requiredExam}</span>}<span>{o.compensation || 'Not specified'}</span></div><Link className={styles.detail} href={'/opportunities/'+encodeURIComponent(o.slug||o.id)}>View eligibility & details <ArrowRight size={18}/></Link></article>)}</div></>}
        <p className={styles.note}>Degree filters use listed qualifications, not a guarantee of eligibility. Always confirm the official notice.</p>
      </section>
    </main><footer className={styles.footer}><Link href="/">EligibleIQ</Link><span>Never find out too late.</span><Link href="/?tab=passport">Your Passport</Link></footer>
  </div>;
}
