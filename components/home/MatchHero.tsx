'use client';

import {useEffect,useState} from 'react';
import {ArrowRight,ArrowUpRight,GraduationCap,BriefcaseBusiness,Trophy,Pause,Play} from 'lucide-react';
import s from './MatchHero.module.css';

const examples = [
  ['3rd semester','Frontend Intern','Google Summer of Code'],
  ['Final year','Graduate Engineer','Smart India Hackathon'],
  ['Fresher','Software Engineer','LFX Mentorship'],
  ['1 year experience','Data Analyst','Outreachy'],
  ['5th semester','Research Intern','Summer Research Fellowship'],
];
const tickets = [
  {title:'Career stage',Icon:GraduationCap},
  {title:'Job',Icon:BriefcaseBusiness},
  {title:'Program',Icon:Trophy},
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

  return <section aria-labelledby="uh-title" className={s.hero} data-paused={paused}
    onPointerMove={e=>{
      if(e.pointerType!=='mouse'||paused)return;
      const el=e.currentTarget;
      const rect=el.getBoundingClientRect();
      el.style.setProperty('--shift',(((e.clientX-rect.left)/rect.width-.5)*14)+'px');
    }}
    onPointerLeave={e=>e.currentTarget.style.removeProperty('--shift')}>
    <div className={s.backdrop} aria-hidden="true">
      <div className={s.left}/><div className={s.right}/>
    </div>
    <div className={s.copy}>
      <h1 id="uh-title">What can I apply for <em>right now?
        <svg viewBox="0 0 400 38" aria-hidden="true"><path d="M5 32 Q170 -10 395 16 Q184 1 5 38Z" fill="#ffb700"/></svg>
      </em></h1>
      <p>Tell us your semester and skills. We will find internships, hiring and more that fit your profile.</p>

      <div className={s.actions}>
        {children}
        <button type="button" className={s.primary} onClick={onMatch}>Find my matches <ArrowUpRight size={20}/></button>
      </div>
      <button type="button" className={s.explore} onClick={onExplore}>Explore all <ArrowRight size={17}/></button>
    </div>
    <div className={s.deck} role="group" aria-label="Illustrative career examples">
      <svg viewBox="0 0 900 80" preserveAspectRatio="none" aria-hidden="true" className={s.lines}>
        <path id="match-branches" d="M450 0V80 M450 0 Q450 34 412 34H180 Q142 34 142 69V80 M450 0 Q450 34 488 34H720 Q758 34 758 69V80" fill="none"/>
        <use href="#match-branches"/>
      </svg>
      {tickets.map(({title,Icon},i)=><div className={s.ticket} key={title}>
        <div className={s.paper}>
          <span className={s.icon}><Icon aria-hidden="true" strokeWidth={2.2}/></span>
          <div><small>{title}</small><strong key={index}>{examples[index][i]}</strong></div>
        </div>
      </div>)}
    </div>
    <div className={s.control}>Sample matches
      <button type="button" aria-label={paused?'Play sample matches':'Pause sample matches'} onClick={()=>setPaused(!paused)}>
        {paused?<Play size={15}/>:<Pause size={15}/>}
      </button>
    </div>
  </section>;
}
