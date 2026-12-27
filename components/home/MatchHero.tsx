'use client';

import {useEffect,useState} from 'react';
import {ArrowRight, ArrowUpRight, CheckCircle2, Code2, Trophy, Radio, Pause, Play, Clock3} from 'lucide-react';
import s from './MatchHero.module.css';

const examples = [
  ['5th semester · CSE','Frontend Intern','Merit Scholarship','3 days left'],
  ['Final year · B.Com','Finance Trainee','Business Challenge','5 days left'],
  ['3rd semester · IT','Web Dev Intern','Campus Hackathon','1 week left'],
  ['Graduate · BCA','Junior Analyst','Graduate Fellowship','2 days left'],
];

export default function MatchHero({onMatch,onExplore,children}:{children:React.ReactNode;onMatch:()=>void;onExplore:()=>void}) {
  const [index,setIndex]=useState(0);
  const [paused,setPaused]=useState(false);
  useEffect(()=>{
    if(paused) return;
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer:number|undefined;
    function sync(){
      window.clearInterval(timer);
      if(!motion.matches && !document.hidden)
        timer=window.setInterval(()=>setIndex(i=>(i+1)%examples.length),5400);
    }
    sync();
    motion.addEventListener('change',sync);
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      window.clearInterval(timer);
      motion.removeEventListener('change',sync);
      document.removeEventListener('visibilitychange',sync);
    };
  },[paused]);
  const [student,role,award,time]=examples[index];
  return <section aria-labelledby="uh-title" className={s.hero} data-paused={paused}>
    <div className={s.copy}>
      <div className={s.label}>For students &amp; freshers</div>
      <h1 id="uh-title">What can I apply for <em>right now?
        <svg viewBox="0 0 400 38" aria-hidden="true"><path d="M5 32 Q170 -10 395 16 Q184 1 5 38Z" fill="#ffb700"/></svg>
      </em></h1>
      <p>Tell us your semester and skills. We will find internships, hiring and more that fit your profile.</p>
      {children}
      <div className={s.actions}>
      <button type="button" className={s.primary} onClick={onMatch}>Find my matches <ArrowUpRight/></button>
      <button type="button" className={s.secondary} onClick={onExplore}>Explore all <ArrowRight/></button>
      </div>
    </div>
    <div className={s.art}>
    <div className={s.scene} aria-hidden="true"/>
    <div className={s.radar} aria-hidden="true">
      <svg viewBox="0 0 1000 230" preserveAspectRatio="none" className={s.orbit}>
        {[0,1,2,3].map(i=><ellipse key={i} cx="500" cy="204" rx={195-i*21} ry={132-i*16} fill="none" stroke="#a991ec" opacity=".38"/>)}
        <path className={s.track} d="M-5 88 C15 213 940 236 1005 10" fill="none" stroke="white" strokeWidth="3"/>
        <path className={s.signals} d="M-5 88 C15 213 940 236 1005 10" fill="none" stroke="white" strokeLinecap="round" strokeWidth="7" strokeDasharray="1 109"/>
      </svg>
      <div className={s.profile}><Radio/><span key={index}>{student}</span></div>
      <div className={s.job}><Code2/><span key={index}>{role}<small><CheckCircle2/>Eligible</small></span></div>
      <div className={s.award}><Trophy/><span key={index}>{award}<small><Clock3/>{time}</small></span></div>
    </div>
    <div className={s.control}>Sample matches
      <button type="button" aria-label={paused?'Play sample matches':'Pause sample matches'} onClick={()=>setPaused(!paused)}>
        {paused?<Play size={15}/>:<Pause size={15}/>}
      </button>
    </div>
    </div>
  </section>;
}
