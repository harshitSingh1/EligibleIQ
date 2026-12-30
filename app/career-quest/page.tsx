'use client'
import {useState,useEffect,useCallback,useRef} from 'react'
import {useFirebase} from '@/components/FirebaseProvider'
import {journal,record,type Snapshot} from './offline'
import {timerKey} from '@/components/QuestTimer'
import {prompts,areas,tracks,plan,today,question,period,type State,type Day} from './plan'
import ideas from './ideas.json'
import archive from './previous-ideas.json'
import {Bookmark,BookmarkCheck,Lightbulb,Leaf,Wallet,GraduationCap,Building2,Globe,Truck,ShieldCheck,LifeBuoy,MapPin,HeartPulse} from 'lucide-react'

type Brief={id:number,title:string,problem:string,brief:string,demo?:string}
const library=new Map<number,Brief>([...ideas,...archive].map(item=>[item.id,item]))
const symbols=[HeartPulse,Leaf,Wallet,GraduationCap,Building2,Globe,Truck,ShieldCheck,LifeBuoy,MapPin]
import Figure from './Figure'
import {Trash2,Pencil,Target,Plus,ExternalLink,Award,Boxes,Trophy,CodeXml,BriefcaseBusiness,Minus,CalendarDays,Layers,Swords,ChartNoAxesColumn,RefreshCw,Rocket,Timer,ArrowRight,Check,ChevronLeft,ChevronRight} from 'lucide-react'
import Squads from './Squads'
import './quest.css'
import './insights.css'

const defaults=['First internship','First job','Career switch']
const blank:State={answers:[],stage:'Student',tech:true,step:0,activeDays:5,days:{},saved:[],seen:[],custom:[],rest:[],done:[]}
const duration=(m:number)=>Math.floor(m/60)+'h '+m%60+'m'
const total=(d:Day)=>Object.values(d).reduce((n,v)=>n+v.minutes,0)
const sources={
 event:['EligibleIQ|/programs','Devpost|https://devpost.com','Devfolio|https://devfolio.co','Unstop|https://unstop.com','Hack2skill|https://hack2skill.com'],
 course:['NPTEL|https://nptel.ac.in','SWAYAM|https://swayam.gov.in','Microsoft Learn|https://learn.microsoft.com/training/','AWS Skill Builder|https://skillbuilder.aws'],
 dsa:['Striver’s A2Z sheet|https://takeuforward.org/strivers-a2z-dsa-course/strivers-a2z-dsa-course-sheet-2','Chai aur Code|https://chaicode.com','LeetCode|https://leetcode.com/quest/','CodeChef|https://www.codechef.com/practice','HackerRank|https://www.hackerrank.com/dashboard'],
 applied:['Smart Apply|/smart-apply'],replies:['Smart Apply|/smart-apply'],network:['Community|/community']
}
const resourceColors:Record<string,string>={
 'nptel.ac.in':'#a52634','swayam.gov.in':'#145394','learn.microsoft.com':'#0067b8','skillbuilder.aws':'#ff9900',
 'takeuforward.org':'#cf392d','chaicode.com':'#ff8b29','leetcode.com':'#ffa116','www.codechef.com':'#62402d','www.hackerrank.com':'#00ea64',
 'devpost.com':'#003e54','devfolio.co':'#3667df','unstop.com':'#1557a6','hack2skill.com':'#5740cc'
}
function Resource({value}:{value:string}){
 const [name,url]=value.split('|')
 const [failed,setFailed]=useState(false)
 const host=url.startsWith('/')?'':new URL(url).hostname
 const color=resourceColors[host]||'#6041dc'
 const logo=host?'https://'+host+'/favicon.ico':'/eligibleiq-logo.png'
 const Icon=sources.dsa.includes(value)?CodeXml:sources.event.includes(value)?Trophy:Award
 return <a className="questBadge" href={url} target="_blank" rel="noreferrer" style={{'--platform':color} as React.CSSProperties}>
 <span aria-hidden="true">{failed?<Icon size={17}/>:host==='learn.microsoft.com'?
 <svg viewBox="0 0 21 21" width="18" height="18"><path fill="#f25022" d="M0 0h10v10H0z"/><path fill="#7fba00" d="M11 0h10v10H11z"/><path fill="#00a4ef" d="M0 11h10v10H0z"/><path fill="#ffb900" d="M11 11h10v10H11z"/></svg>:
 // eslint-disable-next-line @next/next/no-img-element
 <img src={logo} alt="" width={19} height={19} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>}</span>
 {name}<ExternalLink size={13} aria-hidden/></a>
}
export default function Page(){
 const {authReady,canonicalIdentity:id,firebaseUser,profile,applications}=useFirebase()
 const owner=id.authenticated?id.canonicalUid:'guest'
 const call=useCallback(async(body:object)=>{
  const headers:Record<string,string>={'Content-Type':'application/json','x-expected-account-uid':owner||''}
  if(firebaseUser)headers.Authorization='Bearer '+await firebaseUser.getIdToken()
  const r=await fetch('/api/v1/users/me/quest',{signal:AbortSignal.timeout(9000),method:'POST',headers,body:JSON.stringify(body)})
  if(!r.ok){
   const reason=(await r.json().catch(()=>null))?.reason
   throw Error(typeof reason==='string'?reason:String(r.status))
  }
  return r.json()
 },[owner,firebaseUser])
 const stage=profile.academicStage
 const track=stage?.startsWith('Early')||(!stage&&profile.experienceMonths>0)?tracks[2]:stage==='Recent Graduate'?tracks[1]:tracks[0]
 return <main className="quest">{authReady&&owner?<World key={owner} owner={owner} call={call} track={track} tech={/computer|software|coding|python|java|engineering|data science/i.test([profile.branch,profile.skills].join(' '))} applied={applications.filter(a=>(owner==='guest'||a.userId===owner)&&a.appliedAt&&today(new Date(a.appliedAt))===today()).length}/>:<p>Opening your journey…</p>}</main>
}
type Reminder={id:string;name:string;ask:string;day:string}
const missionDay=()=>new Date(Date.now()+19800000).toISOString().slice(0,10)
function DailyAsk({item,busy,onAnswer}:{item:Reminder;busy:boolean;onAnswer:(add:boolean)=>Promise<boolean>}){
 const ref=useRef<HTMLDialogElement>(null)
 const [failed,warn]=useState(false)
 useEffect(()=>{
  const el=ref.current!
  el.showModal()
  return ()=>el.close()
 },[])
 return <dialog ref={ref} className="dailyAsk" aria-labelledby="askText" onCancel={e=>{e.preventDefault();if(!busy)void onAnswer(false)}}>
  <div className="askMark"><Target size={30}/></div>
  <small>{item.name} · Today’s mission</small>
  <h2 id="askText">{item.ask}</h2>
  {failed&&<p role="alert">Couldn’t save your goal. Please try again.</p>}
  <div className="qrow"><button disabled={busy} onClick={()=>void onAnswer(false)}>Okay !!</button>
  <button className="qmain" disabled={busy} onClick={async()=>warn(!await onAnswer(true))}><Plus size={17}/>Add to Goals</button></div>
 </dialog>
}
function World({owner,call,track,tech,applied}:{owner:string,call:(body:object)=>Promise<any>,track:string,tech:boolean,applied:number}){
 const guest=owner==='guest',storage='eiq.quest1:'+owner
 const passport=useRef({track,tech})
 useEffect(()=>{passport.current={track,tech}},[track,tech])
 const [state,set]=useState<State>(),[error,fail]=useState(''),[busy,wait]=useState(false)
 const version=useRef('0'),lock=useRef(false)
 const cached=useRef<Snapshot|undefined>(undefined)
 const [offline,status]=useState(''),[conflict,block]=useState(false)
 async function put(next?:Snapshot){
  cached.current=await journal(owner,{expected:cached.current?.stamp,next})
 }
 function issue(e:unknown){
  if(String(e).includes('409')){
   block(true);status('Progress changed elsewhere. Download your copy before switching versions.')
  }else status('Saved on this device. Sync will retry automatically.')
 }
 async function flush(){
  const pending=cached.current
  if(!pending?.pending)return
  const result=await call({action:'save',version:pending.version,data:pending.data})
  version.current=result.version
  await put(record(result.version,pending.data,false))
  status('')
 }
 async function retry(){
  if(guest||lock.current||conflict)return
  if(!cached.current?.pending){location.reload();return}
  lock.current=true;wait(true)
  try{await flush()}catch(e){issue(e)}finally{lock.current=false;wait(false)}
 }
 useEffect(()=>{
  if(guest||!offline||conflict)return
  const attempt=()=>{if(cached.current?.pending&&document.visibilityState==='visible'&&navigator.onLine)void retry()}
  const timer=setInterval(attempt,120000)
  window.addEventListener('online',attempt)
  return ()=>{clearInterval(timer);window.removeEventListener('online',attempt)}
 },[offline,conflict,owner])
 const [tab,go]=useState('Today'),[goalsOpen,showGoals]=useState(false)
 const [adding,setAdding]=useState(false)
 const [single,selectTile]=useState('')
 const [date,choose]=useState(today()),[draft,edit]=useState<Day>({}),[index,advance]=useState(-2),[extra,type]=useState(''),[msg,say]=useState('')
 const [idea,roll]=useState(()=>ideas[Math.floor(Math.random()*ideas.length)].id)
 const [review,respond]=useState('')
 const [seen,remember]=useState<number[]>([])
 const [reminders,queue]=useState<Reminder[]>([])
 const [groupDay,changeDay]=useState(missionDay)
 const [hasGroups,enablePrompts]=useState(false)
 const askCall=useRef(call)
 useEffect(()=>{askCall.current=call},[call])
 useEffect(()=>{
  if(guest||!hasGroups)return
  let live=true
  const timer=setTimeout(()=>{
   askCall.current({action:'prompts'}).then(({prompts})=>{if(live)queue(prompts||[])}).catch(()=>{})
  },0)
  return ()=>{live=false;clearTimeout(timer)}
 },[guest,hasGroups,groupDay])
 const [now,refresh]=useState(today())
 useEffect(()=>{const t=setInterval(()=>{refresh(today());changeDay(missionDay())},30000);return ()=>clearInterval(t)},[])
 useEffect(()=>{
  let alive=true
  async function load(){
   try{
    let result:{version:string,data?:string|null;hasGroups?:boolean}={version:'0'}
    if(guest)result.data=localStorage.getItem(storage)
    else {
     const local=await journal(owner).catch(()=>undefined)
     if(!alive)return
     cached.current=local
     if(local?.pending){
      result=local
      status('Saved on this device. Sync pending.')
     }else{
      try{
       result=await call({action:'load'})
       if(!alive)return
       if(result.data)await put(record(result.version,result.data,false)).catch(e=>{if(String(e).includes('409'))issue(e)})
      }catch(e){
       if(/40[13]/.test(String(e)))throw e
       result=local??{version:'0'}
       status(local?'Showing your last saved progress.':'Cloud progress unavailable. New entries stay here until sync.')
      }
     }
    }
    if(!alive)return
    enablePrompts(!guest&&result.hasGroups!==false)
    version.current=result.version
    const loaded=result.data?JSON.parse(result.data):{...blank,stage:passport.current.track,tech:passport.current.tech}
    if(!loaded.stageFlow){
     const existing=loaded.step===5
     loaded.step=0
     loaded.stageFlow=true
     if(!existing)loaded.stage=passport.current.track
     loaded.answers=[existing?loaded.answers[0]:defaults[Math.max(0,tracks.indexOf(loaded.stage))],existing?loaded.answers[1]:'7']
    }
    const draft=JSON.parse(sessionStorage.getItem(storage+'stageDraft')||'null')
    if(draft&&draft.version===version.current&&loaded.step===draft.step&&loaded.step<5)Object.assign(loaded,draft.values)
    set(loaded)
    if(cached.current?.pending)void retry()
    if(/^#[0-9a-f]{12}$/i.test(location.hash)||location.hash.includes('.')||location.hash==='#challenge'||(!guest&&sessionStorage.getItem('eligibleiq.pending.challenge')))go('Challenge')
   }catch{if(alive)fail('Couldn’t open your progress. Sign in with a verified account or reload.')}
  }
  load()
  return ()=>{alive=false}
 },[owner])
 useEffect(()=>{
  if(state&&state.step<5){
   const {answers,stage,tech,activeDays,step,goalName}=state
   sessionStorage.setItem(storage+'stageDraft',JSON.stringify({step,version:version.current,values:{answers,stage,tech,activeDays,goalName}}))
  }else if(state)sessionStorage.removeItem(storage+'stageDraft')
 },[state,storage])
 async function save(next:State){
  if(lock.current)return false
  lock.current=true;wait(true);fail('')
  try{
   const data=JSON.stringify(next)
   if(guest)localStorage.setItem(storage,data)
   else {
    if(conflict){fail('Resolve the conflicting copy before saving.');return false}
    try{await put(record(version.current,data,true))}
    catch(e){
     if(String(e).includes('409')){issue(e);return false}
     version.current=(await call({action:'save',version:version.current,data})).version
     status('');set(next);return true
    }
    set(next)
    try{await flush()}catch(e){issue(e)}
    return true
   }
   set(next);return true
  }catch(e){fail(String(e).includes('409')?'Your progress changed in another tab. Reload before saving.':'Couldn’t save. Check your connection and try again.');return false}
  finally{lock.current=false;wait(false)}
 }
 useEffect(()=>{
  if(!state||index!==-2)return
  async function sync(){
   if(!state||lock.current)return
   const k=timerKey(owner)+'log'
   const rows=JSON.parse(localStorage.getItem(k)||'[]') as {id:string,minutes:number,activity:string,at:number}[]
   if(!rows.length)return
   const n=structuredClone(state)
   for(const r of rows){
    if(n.done.includes(r.id)||!r.minutes)continue
    const d=today(new Date(r.at)),day=n.days[d]??={}
    if(total(day)+r.minutes>1440){fail('Your focus session would exceed 24 hours for '+d+'. Check that day’s totals.');return}
    const entry=day[r.activity]??={minutes:0,count:0,note:''}
    entry.minutes+=Math.min(r.minutes,1440-total(day))
    n.done.push(r.id);n.rest=n.rest.filter(x=>x!==d)
   }
   if(await save(n)){
    localStorage.setItem(k,JSON.stringify(JSON.parse(localStorage.getItem(k)||'[]').filter((x:{id:string,minutes:number})=>!n.done.includes(x.id)&&x.minutes)))
    say('Focus minutes included in your daily totals.')
   }
  }
  sync();window.addEventListener('questlog',sync)
  return ()=>window.removeEventListener('questlog',sync)
 },[state,index])
 if(!state)return <p>{error||'Loading your activity…'}</p>
 const s=state,q=question(s),a=s.answers,goal=a[0],ready=s.step===5
 const path=plan(goal,s.tech),options=[...new Set([...path,...s.custom,...areas])]
 const [monday]=period('Week',0)
 const week=Object.entries(s.days).filter(([d,entries])=>d>=monday&&d<=now&&Object.values(entries).some(e=>e.minutes>0||e.count>0||e.note?.trim()))
 const weekDays=Array.from({length:7},(_,i)=>{const day=new Date(monday+'T12:00:00');day.setDate(day.getDate()+i);return today(day)})
 const activeLabel=week.length+' active '+(week.length===1?'day':'days')+' this week'
 const prompt=reminders.find(p=>p.day===groupDay)
 const mins=week.reduce((n,[,d])=>n+total(d),0)
 const update=(patch:Partial<State>)=>save({...s,...patch})
 const answer=(v:string)=>set({...s,answers:[a[0],a[1],...a.slice(2,s.step+1),v,...a.slice(s.step+2)]})
 const valid=q.numeric?q.value!==''&&Number.isInteger(+q.value)&&+q.value>=0&&+q.value<=9999:!!q.value
 const resource=sources[q.key as keyof typeof sources]||[]
 const domains=['Health','Agriculture','Finance','Education','Cities','Sustainability','Transport','Digital safety','Disaster response','Tourism']
 function shuffle(){
  const remaining=ideas.filter(item=>item.id!==idea&&!seen.includes(item.id))
  const pool=remaining.length?remaining:ideas.filter(item=>item.id!==idea)
  const next=pool[Math.floor(Math.random()*pool.length)]
  roll(next.id)
  remember(remaining.length?[...seen,idea]:[idea])
 }
 const item=library.get(idea)!
 const field=Math.floor(idea/20)
 const SymbolIcon=symbols[field]
 const active=s.project===idea,bookmarked=s.saved.includes(idea)
 const project=<article className="projectBrief" data-accent={field%3}>
  <div key={idea} className="projectBody" aria-live="polite" aria-atomic="true">
   <div className="briefHead">
    <span className="briefIcon"><SymbolIcon size={30} aria-hidden/></span>
    <div><small>{domains[field]} · Project idea</small><h3>{item.title}</h3></div>
   </div>
   <p>{item.problem}</p>
   <h4>What to build</h4><p>{item.brief}</p>
   {item.demo&&<div className="briefDemo"><Lightbulb size={21} aria-hidden/><div><strong>Try this demo</strong><p>{item.demo}</p></div></div>}
  </div>
  <div className="briefActions">
   <button disabled={busy} onClick={shuffle}><RefreshCw size={17}/>Regenerate</button>
   <button className="qmain" disabled={busy||active} onClick={()=>update({project:idea,saved:[...new Set([...s.saved,idea])]})}>{active?<Check size={17}/>:<Rocket size={17}/>}{active?'Project started':'Start project'}</button>
   <button disabled={busy} aria-pressed={bookmarked} title={bookmarked?'Remove from saved':'Save for later'} onClick={()=>update({saved:bookmarked?s.saved.filter(x=>x!==idea):[...s.saved,idea]})}>{bookmarked?<BookmarkCheck size={17}/>:<Bookmark size={17}/>}{bookmarked?'Saved':'Save'}</button>
  </div>
 </article>
 const due=(['project','course','event','dsa'] as const).find(k=>{
  if(!s.checked||s.stage!=='Student')return false
  const last=s.reviews?.[k]?.date||s.checked
  const d=new Date(last+'T12:00:00')
  d.setMonth(d.getMonth()+(k==='event'?4:3))
  return today(d)<=now
 })
 const names=single?[single]:Object.keys(draft),current=names[index],entry=draft[current]
 function patch(value:Partial<typeof entry>){edit({...draft,[current]:{...entry,...value}})}
 function begin(d=now,tile=''){
  setAdding(false)
  selectTile(tile)
  choose(d);edit({...s.days[d],...(d===now&&applied?{Applications:{...(s.days[d]?.Applications||{minutes:0,note:''}),count:Math.max(applied,s.days[d]?.Applications?.count||0)}}:{})});advance(-1);say('')
  if(tile){
   edit(old=>({...old,[tile]:old[tile]||{minutes:0,note:'',count:0}}))
   advance(0)
  }
 }
 async function finish(rest=false){
  const days={...s.days}
  if(rest)delete days[date];else days[date]=draft
  if(await update({days,rest:[...s.rest.filter(x=>x!==date),...(rest?[date]:[])],custom:[...new Set([...s.custom,...names.filter(x=>!areas.includes(x))])]})){
   advance(-2);say(rest?'Rest day saved.':duration(total(draft))+' recorded for '+date+'.')
  }
 }
 return <div className="qframe">
 <nav aria-label="Career Quest">
 {['Today','Challenge','Level Up','Insights'].map((t,i)=>{const Icon=[CalendarDays,Swords,Layers,ChartNoAxesColumn][i];return <button key={t} aria-pressed={tab===t} onClick={()=>{go(t);window.scrollTo({top:0})}}><i><Icon size={19}/></i><span>{t}<small aria-hidden="true">{['Log your time','Team up with friends','Find a project','Review your progress'][i]}</small></span></button>})}
 </nav>
 <div className="qcontent">
 {prompt&&<DailyAsk key={prompt.id+prompt.day} item={prompt} busy={busy} onAnswer={async add=>{
  if(add){
   const id=now+':mission:'+prompt.id+':'+prompt.day
   if(!s.resolutions?.[id]&&!await update({resolutions:{...s.resolutions,[id]:{text:prompt.ask,done:false}}}))return false
   if(ready&&tab==='Today'&&index===-2)showGoals(true)
  }
  queue(prev=>prev.filter(item=>item!==prompt))
  return true
 }}/>} 

 {offline&&<p role="status" style={{padding:'12px 16px',borderRadius:16,background:'#f2edff',color:'#352266'}}>{offline} {!conflict?<button disabled={busy} onClick={()=>void retry()}>Retry</button>:<>
 <a download="career-quest.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(state))}>Download my copy</a>{' '}
 <button onClick={async()=>{if(confirm('Discard unsynced progress on this device and load the latest version?')){try{await put();location.reload()}catch{fail('Another tab changed this copy. Reload first.')}}}}>Use latest copy</button></>}</p>}
 {error&&<p role="alert">{error} <button onClick={()=>location.reload()}>Reload</button></p>}

 {tab==='Today'&&<>
 {ready&& <div className="qhero">
 <div>
 <div className="weekStrip"><strong>{duration(mins)} logged</strong><span aria-hidden>/</span>
 <div className="dayDots" tabIndex={0} role="group" aria-label={activeLabel}>
 {weekDays.map(day=>{
  const kind=week.some(([d])=>d===day)?'active':day<now?'missed':day===now?'today':'upcoming'
  return <i key={day} data-kind={kind} role="img" aria-label={stamp(day,{weekday:'long'})+' · '+kind}/>
 })}
 <span role="tooltip">{activeLabel}</span></div></div>
 <h1>Your week, <em>in motion.</em></h1>
 <div className="qrow"><button className="qmain" onClick={()=>begin()}>What did you do today? <ArrowRight size={16}/></button>
 <button aria-expanded={goalsOpen} onClick={()=>showGoals(!goalsOpen)}><Target size={17}/> My goals</button></div>
 </div>
 <div className="qsky" data-active={week.length} aria-hidden><div className="qland"><i/><i/><i/><i/><i/><i/><Rocket size={55}/></div></div>
 </div>}
 {ready&&(index===-2||goalsOpen)&&<Goals key={now} now={now} expanded={goalsOpen} busy={busy} values={s.resolutions||{}} save={resolutions=>update({resolutions})} close={()=>showGoals(!goalsOpen)}/>}
 {ready&&index===-2&&<div className="qtiles todayTiles">
 {[...new Set(['Coding','Projects','Applications',...Object.keys(s.days[now]||{})])].map(k=>{
  const v=s.days[now]?.[k]
  const Icon=k==='Coding'?CodeXml:k==='Projects'?Boxes:k==='Applications'?BriefcaseBusiness:Layers
  const count=Math.max(v?.count||0,k==='Applications'?applied:0)
  return <button key={k} onClick={()=>begin(now,k)}><Icon size={22}/>{k}<strong>{duration(v?.minutes||0)}</strong>
   {count>0&&<small>{count} {k==='Coding'?'solved':k==='Applications'?'applied':'done'}</small>}
   {v?.note&&<span>{v.note}</span>}</button>
 })}
 <button className="addTile" onClick={()=>setAdding(!adding)} aria-expanded={adding}><Plus size={26}/>Add activity</button>
 </div>}
 {ready&&index===-2&&adding&&<section className="qrow">
 {options.filter(o=>!['Coding','Projects','Applications'].includes(o)&&!s.days[now]?.[o]).map(o=><button key={o} onClick={()=>begin(now,o)}>{o}</button>)}
 <input placeholder="Custom activity" maxLength={45} value={extra} onChange={e=>type(e.target.value)}/>
 <button disabled={!extra.trim()||extra.trim() in {}} onClick={()=>{begin(now,extra.trim());type('')}}>Add</button>
 </section>}
 {msg&&<p role="status">{msg}</p>}

 {!ready?<section className="questBoard" key={s.step}>
 <div className="qstep"><small>CAREER CHECK-IN</small><div aria-label={'Step '+(s.step+1)+' of 5'}>{[0,1,2,3,4].map(i=><i key={i} data-lit={i<=s.step}/>)}</div><strong>{s.step+1} / 5</strong></div>
 {s.step===0?<><h1>Where are you <em>right now?</em></h1>
 <p>Choose your stage. The next four questions are tailored to you.</p>
 <div className="qstages">{tracks.map((v,i)=><button key={v} disabled={busy} aria-pressed={s.stage===v} onClick={()=>{if(s.stage!==v)set({...s,stage:v,answers:[defaults[i],a[1]]})}}>
 <Figure kind={i}/><span><strong>{['Student','Fresher','0–2 years'][i]}</strong><small>{['Still in college','Recently graduated','Work experience'][i]}</small></span>
 <b>{s.stage===v&&<Check size={16}/>}</b></button>)}</div></>:<>
 <div className="qprompt"><div className="qtoken">{q.key==='course'?<Award/>:q.key==='project'?<Boxes/>:q.key==='event'?<Trophy/>:q.key==='dsa'?<CodeXml/>:<BriefcaseBusiness/>}</div>
 <small>{s.stage}</small><h2>{q.title}</h2></div>
 {q.numeric?<div className="qrow"><input aria-label={q.title} type="number" inputMode="numeric" min={0} max={9999} placeholder="Applications" value={q.value} onChange={e=>answer(e.target.value)}/><button onClick={()=>answer(String(applied))}>Use Tracker · {applied}</button></div>:
 <div className="qrow binary">{['Yes','No'].map(v=><button key={v} aria-pressed={q.value===v} onClick={()=>answer(v)}>{v==='Yes'?<Check/>:<Minus/>}{v}</button>)}</div>}</>}
 {valid&&<aside className="reply" key={q.value} aria-live="polite"><p>{q.feedback}</p>
 {(!q.positive||q.key==='dsa')&&resource.length>0&&<div className="qrow">{resource.map(x=><Resource key={x} value={x}/>)}</div>}
 {q.key==='project'&&!q.positive&&project}</aside>}
 <div className="qrow qnext">{s.step>0&&<button disabled={busy} onClick={()=>update({step:s.step-1})}>Back</button>}<button className="qmain" disabled={busy||!valid} onClick={async()=>{
 const complete=s.step===4
 if(await update({step:s.step+1,checked:complete?now:s.checked,stageFlow:true,reviews:complete?{}:s.reviews})){
 window.scrollTo({top:0})
 }
 }}>{s.step===4?'See my week':'Continue'} <ArrowRight size={18}/></button></div>
 </section>:<>

 {index!==-2&&<section id="daily" key={index}>
 <div className="qrow"><input type="date" aria-label="Log date" max={now} value={date} onChange={e=>{if(e.target.value&&e.target.value<=now)begin(e.target.value,single)}}/><button onClick={()=>advance(-2)}>Cancel</button></div>
 {index===-1?<><h2>What did you work on?</h2><div className="qrow">{[...new Set([...options,...names])].map(o=><button key={o} aria-pressed={!!draft[o]} onClick={()=>{const next={...draft};if(next[o])delete next[o];else next[o]={minutes:0,count:0,note:''};edit(next)}}>{draft[o]&&<Check size={15}/>}{o}</button>)}</div>
 <div className="qrow"><input maxLength={45} value={extra} onChange={e=>type(e.target.value)} placeholder="Custom activity"/><button disabled={!extra.trim()||extra.trim() in draft} onClick={()=>{edit({...draft,[extra.trim()]:{minutes:0,count:0,note:''}});type('')}}>Add</button></div>
 <div className="qrow"><button disabled={!!s.days[date]} onClick={()=>finish(true)}>Rest day</button><button className="qmain" disabled={!names.length} onClick={()=>advance(0)}>Continue</button></div></>:<>
 {!single&&<small>{index+1} / {names.length}</small>}<h2>{current} · how did it go?</h2>
 {current==='Applications'&&date===now&&<p>{applied} in Tracker. Include these in your total.</p>}
 {current==='Projects'&&s.project!==undefined&&<p>{library.get(s.project)?.title}</p>}
 <div className="qrow">{(['minutes','count'] as const).map(k=><label key={k}>{k==='minutes'?'Total minutes':current==='Coding'?'Problems solved':current==='Applications'?'Total applications':'Completed items'} <input type="number" min={0} value={entry[k]||''} placeholder="0" onChange={e=>patch({[k]:+e.target.value})}/></label>)}
 <input placeholder={current==='Learning'?'What did you study?':'Topic, platform or milestone'} maxLength={120} value={entry.note} onChange={e=>patch({note:e.target.value})}/></div>
 {total(draft)>1440&&<p>Daily time exceeds 24 hours.</p>}
 <div className="qrow"><button onClick={()=>single?advance(-2):advance(index-1)}>Back</button><button className="qmain" disabled={busy||![entry.minutes,entry.count].every(n=>Number.isInteger(n)&&n>=0&&n<=9999)||(!entry.minutes&&!entry.count&&!entry.note.trim())||(index===names.length-1&&total(draft)>1440)} onClick={()=>index===names.length-1?finish():advance(index+1)}>{index===names.length-1?'Save day':'Next'}</button></div></>}
 </section>}
 {due&&index===-2&&<section><small>CAREER REVIEW</small><h2>{prompts[due][0]}</h2>
 <div className="qrow">{['Yes','No'].map(v=><button key={v} aria-pressed={review===v} onClick={()=>respond(v)}>{v}</button>)}</div>
 {review&&<aside><p>{prompts[due][review==='Yes'?1:2]}</p>
 {due==='project'&&review==='No'?project:due!=='project'&&<div className="qrow">{sources[due].map(x=><Resource key={x} value={x}/>)}</div>}
 <button onClick={async()=>{if(await update({reviews:{...s.reviews,[due]:{date:now,value:review}}}))respond('')}}>Save review</button></aside>}</section>}
 </>}
 </>}
 {tab==='Level Up'&&<section><small>{s.stage} · {goal}</small><h2>What will you build next?</h2>{project}
 {(s.saved.length>0||s.project!==undefined)&&<div><h3>Your projects</h3>
 <div className="qrow">{[...new Set([...(s.project!==undefined?[s.project]:[]),...s.saved])].filter(j=>library.has(j)).map(j=><button key={j} onClick={()=>{roll(j);document.querySelector('.projectBrief')?.scrollIntoView({block:'start'})}}>{s.project===j?'Current · ':''}{library.get(j)?.title}</button>)}</div></div>}
 <h3>Career resources</h3>
 {(['course','dsa','event'] as const).filter(key=>s.tech||key!=='dsa').map(key=><div className="questLinks" key={key}><h4>{{course:'Certifications',dsa:'Coding practice',event:'Competitions'}[key]}</h4><div className="qrow">{sources[key].map(x=><Resource key={x} value={x}/>)}</div></div>)}
 <h3>Career check-in</h3><button onClick={async()=>{if(await update({step:0,answers:a.slice(0,2)})){go('Today');advance(-2);window.scrollTo({top:0})}}}>Retake assessment</button></section>}
 {tab==='Insights'&&<Insights s={s} open={d=>{begin(d);go('Today')}}/>}
 {tab==='Challenge'&&<Squads guest={guest} call={call} days={s.days}/>} 
  {guest&&<small>Saved in this browser only. <a href="/sign-in">Sign in</a> for a separate synced journey and challenges.</small>}
 </div></div>
}

const palette=['#8461ff','#14b89b','#ff9955','#499af8','#eb669c','#e4be36']
const stamp=(date:string,opts:Intl.DateTimeFormatOptions={day:'numeric',month:'short'})=>new Date(date+'T12:00:00').toLocaleDateString('en-GB',opts)
const compact=(n:number)=>n<60?n+'m':Math.floor(n/60)+'h'+(n%60?' '+n%60+'m':'')
function Insights({s,open}:{s:State,open:(d:string)=>void}){
 const [kind,range]=useState('Week'),[offset,shift]=useState(0)
 const [start,end]=period(kind,offset)
 const finalDay=new Date(end+'T12:00:00')
 finalDay.setDate(finalDay.getDate()-1)
 const rows=Object.entries(s.days).filter(([d])=>d>=start&&d<end).sort(([a],[b])=>b.localeCompare(a))
 const history=[...new Set([...rows.map(([d])=>d),...s.rest.filter(d=>d>=start&&d<end)])].sort().reverse()
 const sums=new Map<string,number>()
 for(const [,day] of rows)for(const [name,e] of Object.entries(day))sums.set(name,(sums.get(name)||0)+e.minutes)
 const breakdown=[...sums].filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1])
 const minutes=breakdown.reduce((sum,[,n])=>sum+n,0)
 const peak=rows.reduce((best,[d,day])=>total(day)>best.n?{d,n:total(day)}:best,{d:'',n:0})
 const segments=breakdown.length>5?[...breakdown.slice(0,5),['Other activities',breakdown.slice(5).reduce((a,b)=>a+b[1],0)] as [string,number]]:breakdown
 let progress=0
 const stops=segments.map(([,n],i)=>{
  const from=progress
  progress+=100*n/minutes
  return palette[i]+' '+from+'% '+progress+'%'
 })
 const buckets=[]
 for(const cursor=new Date(start+'T12:00:00');today(cursor)<end;){
  const d=today(cursor)
  if(kind==='Year'||kind==='Quarter')cursor.setMonth(cursor.getMonth()+1)
  else cursor.setDate(cursor.getDate()+(kind==='Month'?7:1))
  const until=today(cursor)<end?today(cursor):end
  const n=rows.reduce((sum,[date,day])=>sum+(date>=d&&date<until?total(day):0),0)
  const label=kind==='Week'?stamp(d,{weekday:'short'}):kind==='Month'?stamp(d):stamp(d,{month:'short'})
  buckets.push({d,n,label})
 }
 const max=Math.max(1,...buckets.map(b=>b.n))
 return <div className="pulseView">
 <div className="pulseTools">
 <div className="pulseTabs">{['Week','Month','Quarter','Year'].map(k=><button key={k} aria-pressed={k===kind} onClick={()=>{range(k);shift(0)}}>{k}</button>)}</div>
 <div className="pulseDates"><button aria-label="Previous period" onClick={()=>shift(offset-1)}><ChevronLeft size={18}/></button>
 <span aria-live="polite">{stamp(start)} – {stamp(today(finalDay),{day:'numeric',month:'short',year:'numeric'})}</span>
 <button aria-label="Next period" disabled={!offset} onClick={()=>shift(offset+1)}><ChevronRight size={18}/></button></div>
 </div>
 <div key={start+kind} className="pulseGrid">
 <div className="pulseSky">
 <div><span className="pulseLabel"><Timer size={16}/> Time logged</span>
 <h2>{compact(minutes)}</h2>
 <p>{minutes?breakdown[0][0]+' took '+Math.round(100*breakdown[0][1]/minutes)+'% of your time.':'Log a session to see your time split.'}</p></div>
 <svg aria-hidden="true" viewBox="0 0 240 180">
 <defs><radialGradient id="orb" cx=".32" cy=".21" r=".8"><stop stopColor="#fff6de"/><stop offset=".38" stopColor="#ffbe92"/><stop offset=".72" stopColor="#ef77b4"/><stop offset="1" stopColor="#9135de"/></radialGradient></defs>
 <g transform="rotate(-21 120 90)" fill="none" stroke="#fff" strokeWidth="1.3">
 <ellipse cx="120" cy="90" rx="115" ry="46" strokeDasharray="3 6" opacity=".6"/>
 <ellipse cx="120" cy="90" rx="100" ry="26" stroke="#d6c6ff" strokeWidth="7"/>
 <circle cx="120" cy="90" r="61" fill="url(#orb)" stroke="none"/>
 <path d="M20 90a100 26 0 0 0 200 0" stroke="#fff3ff" strokeWidth="7"/>
 <circle cx="61" cy="130" r="7" fill="#7ff4db"/><circle cx="192" cy="54" r="4" fill="#ffe8a3"/>
 </g></svg>
 <div className="pulseStats">
 <div>Active days<b>{rows.length}</b></div>
 <div>Per active day<b>{rows.length?compact(Math.round(minutes/rows.length)):'—'}</b></div>
 <div>Best day<b>{peak.n?stamp(peak.d)+' · '+compact(peak.n):'—'}</b></div>
 </div></div>
 <section className="pulseChart"><h3>Focus rhythm</h3><p>{kind==='Month'?'Weekly totals by start date':kind==='Week'?'Daily totals':'Monthly totals'}</p>
 <div className="pulseBars" data-year={kind==='Year'}>{buckets.map(({d,label,n},i)=><div key={d}>
 <div style={{height:n?Math.max(4,n/max*80)+'%':'2px',animationDelay:i*45+'ms'}} data-peak={n===max} data-empty={!n}><b>{n?compact(n):''}</b></div><span>{label}</span></div>)}</div>
 </section>
 <section className="pulseMix"><h3>Time by activity</h3>
 <div className="pulseRing" aria-hidden style={{background:minutes?'conic-gradient('+stops.join(',')+')':'var(--tint)'}}><strong>{breakdown.length}<span>{breakdown.length===1?'activity':'activities'}</span></strong></div>
 {segments.map(([name,n],i)=><div className="pulseKey" key={i}><i style={{background:palette[i]}}/>{name}<b>{compact(n)}</b></div>)}
 {!minutes&&<p>No timed sessions yet.</p>}</section>
 <section className="pulseJournal"><h3>Activity history</h3>
 {!history.length&&<button onClick={()=>open(offset?today(finalDay):today())}>Log a day <ArrowRight size={16}/></button>}
 {history.map(d=><article key={d}><time dateTime={d}><b>{stamp(d,{day:'numeric'})}</b>{stamp(d,{month:'short'})}</time>
 <div><strong>{stamp(d,{weekday:'long'})} · {s.days[d]?compact(total(s.days[d])):'Rest day'}</strong>
 <div>{Object.entries(s.days[d]||{}).map(([k,v])=><span key={k}>{k} · {compact(v.minutes)}{v.count?' × '+v.count:''}{v.note?' — '+v.note:''}</span>)}</div></div>
 <button aria-label={'Edit '+d} onClick={()=>open(d)}>Edit</button></article>)}
 </section></div></div>
}

type Resolutions=NonNullable<State['resolutions']>
function Goals({now,expanded,busy,values,save,close}:{now:string,expanded:boolean,busy:boolean,values:Resolutions,save:(next:Resolutions)=>Promise<boolean>,close:()=>void}){
 const year=now.slice(0,4)
 const [period,setPeriod]=useState(now)
 const [draft,edit]=useState<Record<string,string>>({})
 const [editing,rename]=useState('')
 const [removed,undo]=useState<[string,Resolutions[string]]|null>(null)
 const input=useRef<HTMLInputElement>(null)
 const text=draft[period]||''
 const periods=[now,year]
 // The original one-goal keys are valid tasks too.
 const tasks=(k:string)=>Object.entries(values).filter(([id])=>id===k||id.startsWith(k+':'))
 const active=tasks(period)
 function reset(){
  edit(prev=>({...prev,[period]:''}))
  rename('')
 }
 async function submit(e:React.FormEvent){
  e.preventDefault()
  if(!text.trim()||busy)return
  const id=editing||period+':'+crypto.randomUUID()
  if(await save({...values,[id]:{text:text.trim(),done:values[id]?.done??false}})){
   reset()
   input.current?.focus()
  }
 }
 if(!expanded&&!periods.some(k=>tasks(k).length)&&!removed)return null
 const shown=expanded?active:periods.flatMap(tasks)
 const done=shown.filter(([,item])=>item.done).length
 return <div className="goalBox">
 <div className="goalTop"><strong><Target size={19}/> My goals</strong>
 <span>{done} of {shown.length} done</span>
 <button aria-label={expanded?'Close goals':'Add a task'} onClick={close}>{expanded?<Minus size={17}/>:<Plus size={17}/>}</button></div>
 <progress className="goalProgress" aria-label="Goals completed" max={shown.length||1} value={done}/>
 {expanded&&<>
 <div className="qrow">{periods.map(k=><button type="button" key={k} aria-pressed={period===k} onClick={()=>{if(editing)reset();setPeriod(k)}}>{k===now?'Today':'This year'}</button>)}
</div>
 <form className="goalComposer" onSubmit={submit}>
 <input ref={input} aria-label={editing?'Edit task':'New task'} maxLength={180} value={text} onChange={e=>edit({...draft,[period]:e.target.value})} placeholder={period===now?'What do you want to do today?':'What do you want to do this year?'}/>
 <button className="qmain" disabled={busy||!text.trim()}>{editing?<><Check size={16}/>Save</>:<><Plus size={16}/>Add</>}</button>
 {editing&&<button type="button" onClick={reset}>Cancel</button>}
 </form></>}
 {(expanded?[period]:periods).map(k=>tasks(k).map(([id,item])=>
 <div className="goalTask" key={id}>
 <label><input type="checkbox" disabled={busy} checked={item.done} onChange={()=>void save({...values,[id]:{...item,done:!item.done}})}/>
 {!expanded&&<small>{k===now?'Today':year}</small>}<span>{item.text}</span></label>
 {expanded&&<button disabled={busy} aria-label={'Edit '+item.text} onClick={()=>{rename(id);edit({...draft,[period]:item.text});input.current?.focus()}}><Pencil size={16}/></button>}
 <button disabled={busy} aria-label={'Delete '+item.text} onClick={async()=>{
  const next={...values};delete next[id]
  if(await save(next)){undo([id,item]);if(editing===id)reset()}
 }}><Trash2 size={17}/></button>
 </div>))}
 {removed&&<div className="qrow" role="status">Task deleted <button disabled={busy} onClick={async()=>{if(await save({...values,[removed[0]]:removed[1]}))undo(null)}}>Undo</button><button onClick={()=>undo(null)}>Dismiss</button></div>}
 </div>
}
