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
  all:[
    'Still figuring out what suits you?',
    'You can try different kinds of work while you’re still in college. A short experience can tell you which parts you enjoy, which skills you want to build and what kind of first job to look for.',
    'Say you’re curious about data. A hackathon lets you build something quickly with a team. A research project gives you time to dig into why a result looks odd. Which part would you want to spend another week doing?'
  ],
  hackathons:[
    'Even if you don’t win, you have a project to show',
    'A hackathon gives you a chance to turn an idea into a working demo with teammates. When an interviewer asks how you handled a setback, you’ll have a real moment to talk about.',
    'Maybe your campus bus tracker lost its signal during testing. Showing how you added a “last seen” time tells an interviewer what you noticed, what you built and why it mattered to users.'
  ],
  'open-source':[
    'See how a software team works',
    'Joining an existing project means reading someone else’s code, asking questions and responding to feedback. Those are skills you’ll use from your first week on a development team.',
    'Even a small fix can help. If you spot a broken setup step and correct it, a public pull request lets a recruiter see how you explained the problem and worked with the maintainer.'
  ],
  scholarships:[
    'Give yourself more room to choose',
    'If college expenses are limiting your options, a scholarship can make it easier to stay on your course or spend more time building skills for the work you want.',
    'Suppose you’re taking extra shifts to cover tuition. An award that covers part of those fees could free up an afternoon each week for lab work or a portfolio project. Check what the award actually covers.'
  ],
  'research-fellowships':[
    'Find out if you enjoy research',
    'A fellowship lets you work with a mentor on a question that may take weeks to answer. You’ll get a feel for the day-to-day work behind a research job or a postgraduate degree.',
    'An experiment might give you an unexpected result. Explaining how you checked the data and changed your approach gives a future supervisor a clear picture of how you think.'
  ],
  freshers:[
    'Show what you can do before your first job',
    'Graduate roles give you a chance to use coursework, internships and college projects to show you’re ready for work. Reading the job descriptions can also help you decide which of your skills to highlight.',
    'Applying for a support role? Think about a time you helped a classmate fix a setup issue. How you found the cause and explained the fix can show both troubleshooting and communication skills.'
  ],
  'developer-programs':[
    'Build confidence explaining what you know',
    'Developer programs can introduce you to people who use the same tools as you. Building together or teaching a workshop gives you practice explaining technical ideas, a skill you’ll use in team meetings and interviews.',
    'If you run a Git workshop, notice where beginners get stuck. Turning those questions into a short guide gives you a useful portfolio piece and shows how you help teammates learn.'
  ],
  'virtual-experience':[
    'Try the work before choosing a role',
    'A job simulation lets you sample tasks you might do as an intern. It’s a low-pressure way to find out which parts interest you and where you need more practice.',
    'You might enjoy explaining a sales chart to a client more than cleaning the spreadsheet. That’s a clue to explore business analyst roles. If you include the exercise on your résumé, label it as a simulation.'
  ],
  'government-tech':[
    'See where your degree can take you',
    'Public-sector technical roles can involve everything from maintaining networks to testing equipment in a lab. Looking at the actual duties helps you choose work you’d enjoy and plan your preparation early.',
    'Two engineering posts may accept different branches or use different selection tests. Checking those details now can save you months of preparing for a post you can’t apply for.'
  ],
  'exam-to-career':[
    'See which doors your score could open',
    'You may be able to use the same exam score for several career paths. Comparing them helps you decide whether to look for a job, pursue further study or keep both options open.',
    'For example, a GATE score may be useful for both an M.Tech application and a public-sector engineering role. Each can have its own accepted papers, deadlines and application form, so check both notices.'
  ],
  internships:[
    'Get a real answer to “What did you work on?”',
    'An internship lets you try a role with people who can give you feedback. You’ll learn what the job feels like and have a specific contribution to talk about when you apply for full-time work.',
    'Say you helped automate a weekly report. You can explain what the team used to do by hand, what you changed and how you checked the numbers. That gives an interviewer a much clearer picture of your skills.'
  ],
  apprenticeships:[
    'Build skills with someone guiding you',
    'An apprenticeship gives you time to practise a job under supervision. As you repeat tasks and get feedback, you can move from watching someone else do the work to handling parts of it yourself.',
    'In an IT apprenticeship, you might start by shadowing a technician and later resolve support tickets yourself. Those are concrete examples you can share when applying for your first support role.'
  ]
};
export function Impact({hub}:{hub:CareerHubId|'all'}) {
  const [title,value,example]=benefits[hub];
  return <details className={s.impact}>
    <summary><GuideSymbol size={17}/>How this helps <ChevronDown size={16}/></summary>
    <div><section><b>{title}</b><p>{value}</p></section><section><b>What that looks like</b><p>{example}</p></section></div>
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