'use client';

import {useState} from 'react';
import {ChevronDown,TrendingUp as GuideSymbol,Code2,Trophy,GraduationCap,FlaskConical,BriefcaseBusiness,Globe2,Layers,Landmark,Rocket,Laptop,ScrollText,Check} from 'lucide-react';
import type {CareerHubId} from '@/lib/discovery/career-hubs';
import s from './Guide.module.css';

const icons={
  'open-source':Code2,hackathons:Trophy,scholarships:GraduationCap,'research-fellowships':FlaskConical,
  freshers:BriefcaseBusiness,'developer-programs':Rocket,'virtual-experience':Laptop,'government-tech':Landmark,
  'exam-to-career':ScrollText,internships:Globe2,apprenticeships:Layers,
};

export function Mark({url,hub}:{url:string;hub:CareerHubId}) {
  const [failed,fail]=useState('');
  const Icon=icons[hub]??Rocket;
  let domain='';
  try {domain=new URL(url).hostname.replace(/^www\./,'')} catch {}
  if(domain==='srfp.aitchnu.tech') domain='jncasr.ac.in';
  if(/(^|\.)(forms\.gle|unstop\.com|docs\.google\.com|devfolio\.co|linkedin\.com|greenhouse\.io|lever\.co|ashbyhq\.com)$/.test(domain)) domain='';
  return <span className={s.mark} aria-hidden="true"><Icon size={23}/>
    {domain && failed!==domain &&
      // eslint-disable-next-line @next/next/no-img-element
      <img src={'https://www.google.com/s2/favicons?sz=128&domain='+encodeURIComponent(domain)} loading="lazy" decoding="async" referrerPolicy="no-referrer" alt="" width={40} height={40} onError={()=>fail(domain)} onLoad={e=>{if(e.currentTarget.naturalWidth<20)fail(domain)}}/>}
  </span>
}

const benefits={
  all:['Find your direction','Compare two tracks by the work you would actually do.','Try one small task from each before committing a semester.'],
  hackathons:['Build an interview story','A working demo shows how you solve problems with a team under a deadline.','Record a 60-second demo. Explain one decision you made and what changed after testing.'],
  'open-source':['Get real code review','A public contribution shows how you read unfamiliar code and respond to feedback.','Reproduce a small bug, add a failing test and link your fix in your portfolio.'],
  scholarships:['Make study more affordable','Funding can free up time for coursework or a research project.','Compare covered expenses with your actual costs and check renewal rules.'],
  'research-fellowships':['Test a research career','Working with a supervisor helps you decide whether a higher degree suits you.','Read one lab paper and write down a question you would like to investigate.'],
  freshers:['Start your first role','Graduate hiring can give you a route into work with limited professional experience.','Match two job requirements to specific projects before you apply.'],
  'developer-programs':['Grow a technical network','Teaching a tool to peers builds communication skills alongside technical depth.','Run a short workshop and publish a reusable starter project.'],
  'virtual-experience':['Try a role in a day','A simulation lets you sample realistic tasks before choosing an internship.','Save a permitted work sample and label it as a simulation on your CV.'],
  'government-tech':['Plan a public sector career','Tracking notices early helps you align subjects and exam preparation with technical posts.','Check the accepted degree branches and selection stages in the latest notice.'],
  'exam-to-career':['Make your score useful','One exam can support several applications with different cutoffs and deadlines.','List two employers accepting your paper and check whether each needs a separate application.'],
  internships:['Get evidence for your first job','A supervised assignment gives you feedback and a concrete result to discuss in interviews.','Ask for a small deliverable you can own. Record your contribution and the outcome.'],
  apprenticeships:['Learn on the job','Guided workplace practice can build skills that a classroom project rarely tests.','Compare training hours, stipend and the certificate awarded at completion.']
};
export function Impact({hub}:{hub:CareerHubId|'all'}) {
  const [title,value,action]=benefits[hub];
  return <details className={s.impact}>
    <summary><GuideSymbol size={17}/>How this helps <ChevronDown size={16}/></summary>
    <div><section><b>{title}</b><p>{value}</p></section><section><b>Try this</b><p>{action}</p></section></div>
  </details>
}

export function Roadmap({steps}:{steps:readonly {label:string;detail:string}[]}) {
  const [done,set]=useState<number[]>([]);
  return <section className={s.plan}>
    <h2>Preparation plan <small aria-live="polite">{done.length} / {steps.length} done</small></h2>
    <progress value={done.length} max={steps.length||1} aria-label="Preparation progress"/>
    {steps.map((step,i)=><button key={i} type="button" aria-pressed={done.includes(i)} onClick={()=>set(prev=>prev.includes(i)?prev.filter(x=>x!==i):[...prev,i])}>
      <span>{done.includes(i)?<Check size={18}/>:i+1}</span><span><b>{step.label}</b>{step.detail}</span>
    </button>)}
    <small>Checklist resets when you leave this guide.</small>
  </section>
}