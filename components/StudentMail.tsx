'use client';
import {useState,useEffect} from 'react';
import type {CanonicalAppIdentity} from '@/lib/auth/auth-types';
import {studentApiRequest} from '@/lib/auth/student-api-client';
import s from './StudentJourney.module.css';
type Options={daily:boolean,weekly:boolean,available:boolean};
const path='/api/v1/student-mail';
export default function StudentMail({identity}:{identity:CanonicalAppIdentity}){
  const [options,set]=useState<Options>();
  const [status,say]=useState('');
  const [busy,wait]=useState(false);
  useEffect(()=>{
    let alive=true;
    studentApiRequest<Options>(identity,path).then(v=>{if(alive)set(v)}).catch(()=>{if(alive)say('Couldn’t load email choices. Please refresh.')});
    return ()=>{alive=false}
  },[identity]);
  return <section className={s.progress} aria-label="Opportunity emails"><div><b>Opportunity emails</b>
  <p>Based on your Passport. Turn either off here anytime.</p></div>
  {options&&(['daily','weekly'] as const).map(k=><label key={k}><input type="checkbox" checked={options[k]} disabled={busy||(!options.available&&!options[k])} onChange={async()=>{
    wait(true);say('');
    try{set(await studentApiRequest<Options>(identity,path,'PATCH',{daily:options.daily,weekly:options.weekly,[k]:!options[k]}));say('Email preferences saved.')}
    catch{say('Couldn’t save. Please try again.')}finally{wait(false)}
  }}/> {k==='daily'?'New matches · daily':'Monday roundup'}</label>)}
  <small role="status">{options&&!options.available?'Email delivery is currently paused.':status}</small></section>
}