'use client';

import {useEffect,useState} from 'react';
import {useFirebase} from '@/components/FirebaseProvider';
import {getIstCalendarDateKey} from '@/lib/opportunities-data';
import s from './guide.module.css';

const tasks=['Shortlist suitable roles','Practise a skill','Improve one project or résumé bullet','Apply to matching jobs','Check replies and reminders'];
export default function DailyPlan(){
  const {canonicalIdentity,authReady}=useFirebase();
  const [day,setDay]=useState('');
  useEffect(()=>{
    const tick=()=>setDay(getIstCalendarDateKey());
    const timer=setInterval(tick,30000);
    const start=setTimeout(tick,0);
    return ()=>{clearTimeout(start);clearInterval(timer)};
  },[]);
  const id=authReady && day?'eligibleiq.jobplan.'+(canonicalIdentity.canonicalUid||'guest'):'';
  return <Checklist key={id+day} id={id} day={day}/>;
}
function Checklist({id,day}:{id:string;day:string}){
  const [mask,setMask]=useState(()=>{
    if(!id)return 0;
    try{
      const saved=JSON.parse(localStorage.getItem(id)||'null');
      return saved?.day===day && Number.isInteger(saved.mask)?Number(saved.mask)&31:0;
    }catch{return 0}
  });
  const [temporary,setTemporary]=useState(false);
  const count=tasks.filter((_,i)=>mask&(1<<i)).length;
  return <aside id="plan" className={s.plan}>
    <small>DAILY CHECKLIST</small>
    <h2>Today’s plan</h2>
    <div role="status">{count===tasks.length?'All done for today':count+' of '+tasks.length+' complete'}</div>
    <progress max={tasks.length} value={count} aria-label="Daily progress"/>
    {tasks.map((task,i)=><label key={task}>
      <input type="checkbox" disabled={!id} checked={Boolean(mask&(1<<i))} onChange={()=>{
        const next=mask^(1<<i);
        setMask(next);
        try{localStorage.setItem(id,JSON.stringify({day,mask:next}));setTemporary(false)}
        catch{setTemporary(true)}
      }}/>{task}</label>)}
    <p>{temporary?'Progress lasts until you leave this page.':'Saved on this device. Resets at midnight IST.'}</p>
    <a href="#step-1">Go to the first step ↓</a>
  </aside>;
}
