import Link from 'next/link';
import {ArrowUpRight,ArrowLeft,CalendarDays,Compass} from 'lucide-react';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import {CAREER_HUBS} from '@/lib/discovery/career-hubs';
import {getProgramConditionLabel,getProgramOutcomeLabel} from '@/lib/discovery/program-directory';
import {getIstCalendarDateKey,type OpportunityRecord} from '@/lib/opportunities-data';
import type {PublicRecurringProgram} from '@/lib/programs-exams/types';
import {Impact,Mark,Roadmap} from './GuideTools';
import {CareerHubHeroVector} from './CareerHubIllustrations';
import styles from './Directory.module.css';
import s from './Guide.module.css';

interface ProgramDetailViewProps {
  program: PublicRecurringProgram;
  cycles: readonly OpportunityRecord[];
  catalogueUnavailable: boolean;
  relatedPrograms: readonly PublicRecurringProgram[];
}

export default function ProgramDetailView({
  program,
  cycles,
  catalogueUnavailable,
  relatedPrograms,
}: ProgramDetailViewProps) {

  const today=getIstCalendarDateKey(new Date());
  const rounds=(program.explicitCycles||[]).filter(c=>c.deadline>=today);
  const info=program.eligibilityInfo;
  const exam=program.qualificationRelationship;
  const resources=program.resources.filter(r=>r.url!==program.url);
  const hub='/programs?hub='+program.hub;
  const closed=['dormant','suspended','discontinued'].includes(program.programCondition||'');
  return <div className={styles.shell} data-surface="program-detail">
    <a className="eiq-skip-link" href="#main-content">Skip to main content</a>
    <main id="main-content" tabIndex={-1} className={styles.main+' '+s.guide}>
      <Link href={hub}><ArrowLeft size={16}/>{CAREER_HUBS[program.hub].title}</Link>
      <header className={s.banner}>
        <div className={s.art} aria-hidden="true"><CareerHubHeroVector hub={program.hub}/></div>
        <div className={s.badge}><Mark url={program.url} hub={program.hub}/>{program.organization===program.name?program.categoryLabel:program.organization} {program.geography&&' · '+program.geography}</div>
        <h1>{program.name}</h1>
        <p>{program.overview}</p>
        <a className={s.cta} target="_blank" rel="noopener noreferrer" href={program.url}>Visit official site <ArrowUpRight size={17}/></a>
        <Impact hub={program.hub}/>
      </header>
      <div className={s.grid}>
        <div>
          <section>
            <h2><CalendarDays size={20}/>Application window</h2>
            {catalogueUnavailable&&<p>Catalogue temporarily unavailable. Check the official site.</p>}
            {closed&&<b>Availability notice · {getProgramConditionLabel(program)}</b>}
            {!closed&&!cycles.length&&!rounds.length&&!catalogueUnavailable&&<b>No verified open cycle in our catalogue<small>Future dates have not been confirmed here.</small></b>}
            {rounds.map(c=><a key={c.id} href={c.applicationUrl} target="_blank" rel="noopener noreferrer" className={s.line}>
              <span>{c.cycleLabel}<small>{c.openingDate>today?'Opens '+c.openingDate:'Open'} · Deadline {c.deadline}{c.assessmentDate&&' · Assessment '+c.assessmentDate}</small>{c.notes||c.evidenceNote}</span><ArrowUpRight size={18}/>
            </a>)}
            {cycles.map(o=><Link key={o.id} href={'/opportunities/'+encodeURIComponent(o.slug||o.id)} className={s.line}>
              <span><small>Verified cycle</small>{o.title}<small>{[o.deadline&&'Listed deadline: '+o.deadline,o.compensation].filter(Boolean).join(' · ')}</small></span><ArrowUpRight size={18}/>
            </Link>)}
            {!closed&&!cycles.length&&!rounds.length&&program.historicalGuidance&&<p>Past editions · {program.historicalGuidance.timingLabel}. {program.historicalGuidance.note}</p>}
          </section>
          <section>
            <h2><Compass size={20}/>Who can apply?</h2>
            <p>{program.formatNote}</p>
            {info&&<><div className={s.tags}>{[...new Set([...info.stageLabels,...info.degrees])].map(x=><span key={x}>{x}</span>)}</div>
              <p>{info.summary} {info.note}</p></>}
            {exam&&<p><b>Qualification Link ({exam.examKey})</b> {exam.distinctionNote} {exam.acceptanceScope}</p>}
            <small>Check the current edition’s rules before applying.</small>
          </section>
          <section><h2>What you could gain</h2>
            {(program.possibleOutcomes?.length?program.possibleOutcomes:[getProgramOutcomeLabel(program)]).map(x=><p key={x}>✦ {x}</p>)}
          </section>
        </div>
        <div>
          <Roadmap key={program.slug} steps={program.stepDetails}/>
          <details className={s.source}>
            <summary>Program <em>scope &amp; provenance.</em></summary>
            <p>{program.sourceProvenance?.evidenceSummary || program.supportingEvidence || program.organization}</p>
            <small>Illustrative preparation guide, not a confirmed cycle timeline: verify dates with {program.organization}.</small>
          </details>
          {!!resources.length&&<section><h2>Official resources</h2>{resources.map(r=><a key={r.url} className={s.line} href={r.url} target="_blank" rel="noopener noreferrer"><span>{r.label}<small>{r.note}</small></span><ArrowUpRight size={16}/></a>)}</section>}
        </div>
      </div>
      {!!relatedPrograms.length&&<><h2>Explore similar opportunities</h2><div className={s.related}>
        {relatedPrograms.slice(0,3).map(p=><Link prefetch={false} key={p.slug} href={'/programs/'+p.slug}><Mark hub={p.hub} url={p.url}/>{p.name}<ArrowUpRight size={17}/></Link>)}
      </div><Link href={hub}>View all in {CAREER_HUBS[program.hub].title} →</Link></>}
    </main>
    <PublicSiteFooter/>
  </div>
}