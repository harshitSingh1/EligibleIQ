'use client';
import Link from 'next/link';
import {useState,useEffect,useRef,useMemo} from 'react';
import {X,ArrowRight,Target,CheckCircle2} from 'lucide-react';
import {ACADEMIC_STAGES,DEGREE_OPTIONS,type StudentProfile,type OpportunityRecord} from '@/lib/opportunities-data';
import {shortlist} from '@/lib/student-matches';
import {calculatePassportCompleteness} from '@/lib/passport/passport-engine';
import s from './StudentJourney.module.css';

const messages={
  matches:'Keep your matches handy',save:'Save this opening for later',tracker:'Keep your applications together',
  notifications:'Stay ahead of deadlines',apply:'Prepare your application',community:'Share what worked for you',eligible:'Filter by your Passport'
};
export type Intent={kind:keyof typeof messages,id?:string,step?:number};
const key='eiq:next:v1';
export function count(event:string){
  if(navigator.doNotTrack==='1'||(navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl)return;
  try{
    const k='eiq:visit:'+event;
    if(sessionStorage.getItem(k))return;
    sessionStorage.setItem(k,'1');
    void fetch('/api/v1/growth',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({event,device:innerWidth<781?'mobile':'desktop'})}).catch(()=>{});
  }catch{}
}
export function pending():Intent|null{
  try{
    const v=JSON.parse(sessionStorage.getItem(key)||'null');
    if(v&&v.until>Date.now()&&Object.hasOwn(messages,v.kind)&&(!v.id||typeof v.id==='string'))return v;
  }catch{}
  return null;
}
export function consume(){const v=pending();sessionStorage.removeItem(key);if(v)count("return_"+v.kind)}
export function remember(intent:Intent){
  try{sessionStorage.setItem(key,JSON.stringify({...intent,until:Date.now()+1800000}))}catch{}
  count('start_'+intent.kind)
}
export function Join({intent}:{intent:Intent}){
  return <div className={s.box}><small>Free student account</small><h2>{messages[intent.kind]}</h2>
    <p>{intent.kind==='save'?'Sign in and we’ll bookmark this role for you.':'Use Google or email to keep your Passport and picks across devices.'}</p>
    <a className={s.cta} onClick={()=>remember(intent)} href="/sign-up">Create free account <ArrowRight size={17}/></a>
    <a className={s.link} onClick={()=>remember(intent)} href="/sign-in">Sign in</a></div>
}
export function Sheet({close,children}:{close:()=>void,children:React.ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close()},[]);
  return <dialog ref={ref} aria-label="Personalize EligibleIQ" className={s.dialog} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}>
    <div className={s.inside}><button className={s.x} onClick={close} aria-label="Close"><X size={19}/></button>{children}
    <button className={s.link} onClick={close}>Maybe later</button></div></dialog>
}
export function Quick({profile,jobs,busy,save}:{profile:StudentProfile,jobs:OpportunityRecord[],busy:boolean,save:(p:StudentProfile)=>void}){
  const [result,set]=useState<StudentProfile>();
  const [when,stamp]=useState(0);
  const [error,warn]=useState('');
  const rows=useMemo(()=>result?shortlist(jobs,result,when):[],[jobs,result,when]);
  const total=rows.filter(x=>x.eligible).length;
  return <div className={s.box}><small><Target size={16}/> Quick match</small>
    <form hidden={!!result} onSubmit={e=>{
      e.preventDefault();
      const data=new FormData(e.currentTarget);
      const skills=[...new Set(String(data.get('skills')).split(/[,\n]/).map(x=>x.trim()).filter(Boolean))];
      if(!skills.length||skills.some(x=>x.length>50)||skills.length>100){warn('Enter up to 100 skills, each under 51 characters.');return}
      const next={...profile,degree:String(data.get('degree')),academicStage:data.get('year') as StudentProfile['academicStage'],skills};
      warn('');stamp(Date.now());save(next);set(next);count('assessed')
    }}>
      <h2>What are you studying?</h2><p>We’ll check current openings. You can refine your answers later.</p>
      <label>Degree<select required name="degree" defaultValue={profile.degree}><option value="">Choose your degree</option>{DEGREE_OPTIONS.map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Where are you now?<select required name="year" defaultValue={profile.academicStage}><option value="">Choose your year</option>{ACADEMIC_STAGES.map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Skills, separated by commas<input required pattern={String.raw`.*[^,\s].*`} name="skills" defaultValue={profile.skills.join(', ')} placeholder="Python, SQL, Excel" maxLength={500}/></label>
      {error&&<p role="alert">{error}</p>}<button className={s.cta}>Find my opportunities <ArrowRight size={18}/></button>
    </form>
    {result&&<><h2 aria-live="polite">{busy?'Checking openings…':total+' likely eligible'}</h2>
      <p>{rows.length-total} skill matches need more details. Check the official criteria before applying.</p>
      {!busy&&!rows.length&&<p>Try a broader skill or browse all listings. <Link href="/?tab=dashboard">Explore all →</Link></p>}
      {rows.slice(0,3).map(({o,eligible,hits})=><a className={s.row} key={o.id} target="_blank" rel="noopener noreferrer" href={o.officialUrl}><strong>{o.title} ↗</strong>{o.organization} · {eligible?'Likely eligible':'Check criteria'} {hits.slice(0,2).join(' · ')}</a>)}
      <button className={s.link} onClick={()=>set(undefined)}>Change answers</button><Join intent={{kind:'matches'}}/></>}
  </div>
}
export function Nudge({open,detail,blocked}:{open:()=>void,detail:string|null,blocked:boolean}){
  const [visible,show]=useState(false);
  const seen=useRef(new Set<string>());
  useEffect(()=>{
    try{if(Number(localStorage.getItem('eiq:snooze'))>Date.now())return}catch{return}
    count('guest');
    if(detail)seen.current.add(detail);
    let seconds=0;
    const t=setInterval(()=>{if(document.visibilityState==='visible'&&(seen.current.size>=3||++seconds>=90)){show(true);clearInterval(t)}},1000);
    return ()=>clearInterval(t)
  },[detail]);
  if(!visible||blocked||detail)return null;
  function dismiss(){show(false);try{localStorage.setItem('eiq:snooze',String(Date.now()+604800000))}catch{}}
  return <aside className={s.nudge}><button className={s.x} aria-label="Dismiss for seven days" onClick={dismiss}><X size={18}/></button>
  <strong>Too many tabs open?</strong><p>Use your degree and skills to narrow the list.</p><button className={s.cta} onClick={()=>{dismiss();open()}}>Get my matches →</button></aside>
}
export function Progress({profile,saved,tracked,isDashboard=false}:{profile:StudentProfile,saved:boolean,tracked:boolean,isDashboard?:boolean}){
  const pct=calculatePassportCompleteness(profile).overallPercentage;
  useEffect(()=>{if(pct===100)count('complete');if(saved)count('saved');if(tracked)count('tracked')},[pct,saved,tracked]);
  if(pct===100 && (isDashboard || (saved && tracked)))return null;
  return <div className={s.progress}><strong>Passport · {pct}%</strong><progress max={100} value={pct}/>
    {['Account',profile.degree&&'Degree',profile.skills.length>0&&'Skills',saved&&'Shortlist',tracked&&'Application'].map(x=>x&&<span key={String(x)}><CheckCircle2 size={15}/>{x}</span>)}
    <a href={pct<100?'/?tab=passport':saved?'/?tab=tracker':'/?tab=dashboard'}>{pct<100?'Finish your Passport':saved?'Track an application':'Find a role'} →</a></div>
}
