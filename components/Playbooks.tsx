'use client';
import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,CheckCircle2,FolderOpen,FileText,Send,Rocket,Wallet,Timer,X,Trophy} from 'lucide-react';
import s from './Community.module.css';

const lessons=[
  {title:'Show your best build',icon:FolderOpen,tag:'Portfolio',color:'#603acf',
   steps:['Choose one problem you can explain in a sentence.','Show the before and after. Point out exactly what you built.','Test the demo link in a private browser window.'],
   example:'Our club lost event signups in chat. I built a form that flags duplicates. Here’s a 30-second demo using sample names.',
   question:'What helps a reviewer judge your work fastest?',choices:['A wall of tool logos','A working demo with your contribution'],answer:1,
   why:'A demo shows the outcome. Your explanation tells the reviewer which decisions were yours.'},
  {title:'Turn a task into a result',icon:FileText,tag:'Résumé',color:'#1269bf',
   steps:['Pick one skill the job description mentions.','Find a moment you used it. Start with the action you took.','Add a result you can defend. Use scope if you never measured impact.'],
   example:'Instead of “Helped with events”, try “Coordinated room bookings and speaker schedules for three campus workshops.” Use your own facts.',
   question:'You didn’t track attendance. What should you report?',choices:['The workshops you organised','An estimated increase in attendance'],answer:0,
   why:'Specific, verifiable work gives an interviewer a useful follow-up question.'},
  {title:'Write a message worth answering',icon:Send,tag:'Outreach',color:'#bb406c',
   steps:['Mention one detail from the recipient’s work.','Offer something relevant you made or noticed.','End with one question they can answer in a line.'],
   example:'Hi Mira, I tried your transit map on my phone. I sketched a larger stop selector for small screens. Would a screenshot be useful?',
   question:'What makes this easy to answer?',choices:['A complete career history','One specific, low-effort request'],answer:1,
   why:'A small question respects their time. If they decline, thank them and move on.'},
  {title:'Get to a demo before midnight',icon:Timer,tag:'Hackathon',color:'#be5013',
   steps:['Read the judging rubric and pick one user problem.','Split the team across the demo, core logic and story. Agree on sample data first.','Freeze new features early. Rehearse a fallback recording if the rules allow it.'],
   example:'For a campus lost-and-found, show a student posting a lost key and finding a match. Leave chat and badges for later.',
   question:'Two hours left and the main flow breaks. What now?',choices:['Fix the main flow and rehearse','Start another feature'],answer:0,
   why:'A complete example helps judges see who benefits and how the solution works.'},
  {title:'Earn your first client',icon:Wallet,tag:'Student income',color:'#097969',
   steps:['Choose a small service you can deliver between classes, like tutoring or editing clips.','Make a sample with your own material and show it to one relevant club or local business.','Agree in writing on the fee, deadline, payment date and revision limit before you begin.'],
   example:'I can turn your event footage into two captioned clips by Friday, with one revision. Can I send a sample and quote?',
   question:'Someone asks you to pay to unlock a job. What next?',choices:['Pay to reserve the slot','Pause and verify the organisation independently'],answer:1,
   why:'Treat upfront job fees as a warning sign. Never share payment codes or passwords.'},
  {title:'Test a startup in one week',icon:Rocket,tag:'Founder sprint',color:'#6742ae',
   steps:['Ask three potential users about the last time the problem happened.','Offer a manual version before writing more code.','Choose a signal in advance, like a second booking. Review what happened after seven days.'],
   example:'Before building a club scheduling app, coordinate one event with a shared sheet. See whether the organiser comes back for the next one.',
   question:'Which signal tells you more?',choices:['A club asks to run its next event with you','Friends like the logo'],answer:0,
   why:'Repeat use is evidence of a real need. Your next test can explore willingness to pay.'}
];

export default function Playbooks(){
  const [current,choose]=useState(0);
  const [answer,pick]=useState<number>();
  const [done,complete]=useState<number[]>([]);
  const dialog=useRef<HTMLDialogElement>(null);
  const lesson=lessons[current];
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem('eiq-challenges-v1')||'[]');
      if(Array.isArray(saved))complete(lessons.map((_,i)=>i).filter(i=>saved.includes(i)));
    }catch{}
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  function start(i:number){choose(i);pick(undefined);dialog.current?.showModal();dialog.current?.scrollTo(0,0)}
  return <section id="guides" className={s.section}>
    <div className={s.row}><h2>Career challenges</h2>
      <span className={s.kicker}><Trophy size={17}/> {done.length}/6 on this device</span>
      <progress max={6} value={done.length} aria-label="Completed challenges"/>
    </div>
    <div className={s.grid}>{lessons.map(({title,tag,icon:Icon,color},i)=>
      <button key={tag} className={s.card} style={{'--tone':color} as React.CSSProperties} onClick={()=>start(i)}>
        <span className={s.art}><Icon size={34}/></span>
        <span>{tag}</span><strong>{title}</strong>
        <span>{done.includes(i)?<><CheckCircle2 size={16}/> Completed</>:<>3 steps · 1 quiz <ArrowUpRight size={16}/></>}</span>
      </button>)}</div>
    <dialog ref={dialog} className={s.lesson} aria-labelledby="lesson-heading">
      <button className={s.close} aria-label="Close guide" onClick={()=>dialog.current?.close()}><X size={18}/></button>
      <span className={s.kicker}>{lesson.tag}</span>
      <h2 id="lesson-heading">{lesson.title}</h2>
      <ol>{lesson.steps.map(step=><li key={step}>{step}</li>)}</ol>
      <blockquote>{lesson.example}</blockquote>
      <h3>{lesson.question}</h3>
      {lesson.choices.map((text,i)=><button key={text} className={s.choice} aria-pressed={answer===i} onClick={()=>{
        pick(i);
        if(i===lesson.answer&&!done.includes(current)){
          const next=[...done,current];complete(next);
          try{localStorage.setItem('eiq-challenges-v1',JSON.stringify(next))}catch{}
        }
      }}>{text}</button>)}
      <div role="status">{answer!==undefined&&(answer===lesson.answer?
        <><p>Exactly! {lesson.why}</p><button className={s.cta} onClick={()=>{
          const next=lessons.findIndex((_,i)=>!done.includes(i));
          if(next===-1)dialog.current?.close();else start(next);
        }}>{done.length===6?'All six complete':'Next challenge'}</button></>:<p>Try again. Which option puts the lesson into practice?</p>)}</div>
    </dialog>
  </section>
}
