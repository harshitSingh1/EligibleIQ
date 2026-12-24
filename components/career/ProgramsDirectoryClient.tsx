'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {ArrowUpRight,Search,BookOpen,Code2,Trophy,GraduationCap,FlaskConical,BriefcaseBusiness,Globe2,Layers,Landmark,Rocket,Laptop,ScrollText} from 'lucide-react';
import ExperienceState from '@/components/ExperienceState';
import { CAREER_HUBS, type CareerHubId } from '@/lib/discovery/career-hubs';
import {
  PROGRAM_AUDIENCE_FILTERS,
  PROGRAM_CONDITION_META,
  getProgramCondition,
  getProgramConditionLabel,
  getProgramOutcomeLabel,
  matchesProgramAudienceFilter,
  type ProgramAudienceFilterId,
  type ProgramCondition,
  type RecurringProgram,
} from '@/lib/discovery/program-directory';
import styles from '../StudentBrowse.module.css';
import {prepareRoutes} from '@/lib/discovery/hub-planner';
import type {PublicExamDefinition} from '@/lib/programs-exams/types';
import {CareerHubHeroVector} from './CareerHubIllustrations';

const icons={
  'open-source':Code2,hackathons:Trophy,scholarships:GraduationCap,'research-fellowships':FlaskConical,
  freshers:BriefcaseBusiness,'developer-programs':Rocket,'virtual-experience':Laptop,'government-tech':Landmark,
  'exam-to-career':ScrollText,internships:Globe2,apprenticeships:Layers,
};

interface ProgramsDirectoryClientProps {
  initialHub?:CareerHubId|'all';
  exams?:PublicExamDefinition[];
  programs: readonly RecurringProgram[];
  openCycleCounts: Record<string, number>;
  catalogueUnavailable: boolean;
}

export default function ProgramsDirectoryClient({
  initialHub='all',exams=[],
  programs,
  openCycleCounts,
  catalogueUnavailable,
}: ProgramsDirectoryClientProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [selectedHub, setSelectedHub] = useState<CareerHubId | 'all'>(initialHub);
  const [selectedAudience, setSelectedAudience] = useState<ProgramAudienceFilterId>('all');
  const [selectedCondition, setSelectedCondition] = useState<ProgramCondition | 'all'>('all');

  const availableHubs=Object.keys(CAREER_HUBS) as CareerHubId[];
  const [limit,setLimit]=useState(12);
  const normalizedQuery = query.trim().toLowerCase();

  const filtered = programs.filter((program) => {
    if (selectedHub !== 'all' && program.hub !== selectedHub) return false;
    if (!matchesProgramAudienceFilter(program, selectedAudience)) return false;
    if (selectedCondition !== 'all' && getProgramCondition(program) !== selectedCondition) {
      return false;
    }
    if (!normalizedQuery) return true;
    return [
      program.name,
      program.organization,
      program.categoryLabel,
      program.overview,
      program.formatNote,
      program.geography || 'India',
      getProgramOutcomeLabel(program),
      getProgramConditionLabel(program),
      CAREER_HUBS[program.hub].title,
      program.qualificationRelationship?.examKey || '',
      ...(program.eligibilityInfo?.degrees || []),
      ...program.aliases,
    ]
      .join(' ')
      .toLowerCase()
      .includes(normalizedQuery);
  });

  const hasFilter =
    selectedHub !== 'all' ||
    selectedAudience !== 'all' ||
    selectedCondition !== 'all' ||
    query.trim() !== '';

  const resetFilters = () => {
    setQuery('');
    setSelectedHub('all');
    setSelectedAudience('all');
    setSelectedCondition('all');
  };

  const extras=selectedHub==='all'||selectedAudience!=='all'||selectedCondition!=='all'?[]:
    prepareRoutes(selectedHub,programs.filter(p=>p.hub===selectedHub),exams)
      .filter(c=>!c.program&&[c.title,c.summary,c.tag].join(' ').toLowerCase().includes(normalizedQuery));
  return <section className={styles.page} id="program-library" aria-labelledby="library-title">
    <header className={styles.hero}>
      <div>
        <span className={styles.kicker}><BookOpen size={16}/> Preparation guides</span>
        <h1 id="library-title">{selectedHub==='all'?'Programs':CAREER_HUBS[selectedHub].title}</h1>
        <Link href={'/?tab=dashboard'+(selectedHub==='all'?'':'&hub='+selectedHub)}>Find openings <ArrowUpRight size={16}/></Link>
      </div>
      <div className={styles.art} aria-hidden="true"><CareerHubHeroVector hub={selectedHub==='all'?'developer-programs':selectedHub}/></div>
    </header>
    <div className={styles.toolbar} onChangeCapture={()=>setLimit(12)}>
      <label><Search size={18}/><input type="search" placeholder="Search programs or organisations" aria-label="Search recurring programs" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="Program category" value={selectedHub} onChange={e=>{
        const hub=e.target.value as CareerHubId|'all';
        setSelectedHub(hub);
        window.history.replaceState(null,'',hub==='all'?'/programs':'/programs?hub='+hub);
      }}>
        <option value="all">All categories</option>
        {availableHubs.map(h=><option key={h} value={h}>{CAREER_HUBS[h].title}</option>)}
      </select>
      <select aria-label="Student pathway" value={selectedAudience} onChange={e=>setSelectedAudience(e.target.value as ProgramAudienceFilterId)}>
        {PROGRAM_AUDIENCE_FILTERS.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}
      </select>
      <select aria-label="Availability" value={selectedCondition} onChange={e=>setSelectedCondition(e.target.value as ProgramCondition|'all')}>
        <option value="all">All availability states</option>
        {Object.entries(PROGRAM_CONDITION_META).map(([key,meta])=><option key={key} value={key}>{meta.label}</option>)}
      </select>
    </div>
    <div className={styles.row}>
      <strong aria-live="polite">{filtered.length} programs</strong>
      {hasFilter&&<button onClick={()=>{resetFilters();setLimit(12);window.history.replaceState(null,'','/programs')}}>Clear filters</button>}
    </div>
    {catalogueUnavailable&&<ExperienceState kind="unavailable" title="Catalogue reconnecting" description="Guides are available while we check application dates." onRetry={()=>router.refresh()}/>}
    {!filtered.length&&!extras.length&&<p>No programs match these filters.</p>}
    <div className={styles.grid}>
      {filtered.slice(0,limit).map(program=>{
        const Icon=icons[program.hub]??BookOpen;
        const count=openCycleCounts[program.slug]??0;
        const category=program.hub==='virtual-experience'?getProgramOutcomeLabel(program):program.categoryLabel;
        const org=program.name.toLowerCase().includes(program.organization.toLowerCase())?'':program.organization;
        return <Link key={program.slug} prefetch={false} className={styles.card} href={'/programs/'+program.slug} data-tone={availableHubs.indexOf(program.hub)%4}>
          <div className={styles.row}>
            <span className={styles.tile}><Icon size={22}/></span>
            <div className={styles.org}><strong>{category}</strong>{org&&<small>{org}</small>}</div>
            <ArrowUpRight size={19}/>
          </div>
          <h2>{program.name}</h2>
          <p>{program.overview}</p>
          <div className={styles.bottom}>
            <span className={styles.badge}>{count?count+' verified open '+(count===1?'cycle':'cycles'):getProgramConditionLabel(program)}</span>
            {program.geography&&<small><Globe2 size={14}/>{program.geography}</small>}
          </div>
        </Link>
      })}
    </div>
    {limit<filtered.length&&<button className={styles.more} onClick={()=>setLimit(limit+12)}>Show more · {filtered.length-limit} left</button>}
    {!!extras.length&&<section>
      <h2>More routes and official sites</h2>
      <div className={styles.grid}>{extras.map(c=><article className={styles.card} key={c.key}>
        <h3><a href={c.url} target="_blank" rel="noopener noreferrer">{c.title} <ArrowUpRight size={16}/></a></h3>
        <p>{c.summary}</p>
        {!!c.steps?.length&&<details><summary>How to start</summary>{c.steps.map(x=><p key={x.label}><b>{x.label}</b> {x.detail}</p>)}</details>}
      </article>)}</div>
    </section>}
  </section>
}
