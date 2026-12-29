'use client'
import {useState,useEffect,useCallback,useRef} from 'react'
import {useFirebase} from '@/components/FirebaseProvider'
import {timerKey,startFocus} from '@/components/QuestTimer'
import {prompts,areas,tracks,goals,plan,today,question,period,type State,type Day} from './plan'
import {quotes} from './quotes'
import ideas from './ideas.json'
import archive from './previous-ideas.json'
import {Bookmark,BookmarkCheck,Lightbulb,Leaf,Wallet,GraduationCap,Building2,Globe,Truck,ShieldCheck,LifeBuoy,MapPin,HeartPulse} from 'lucide-react'

type Brief={id:number,title:string,problem:string,brief:string,demo?:string}
const library=new Map<number,Brief>([...ideas,...archive].map(item=>[item.id,item]))
const symbols=[HeartPulse,Leaf,Wallet,GraduationCap,Building2,Globe,Truck,ShieldCheck,LifeBuoy,MapPin]
import Figure from './Figure'
import {Award,Boxes,Trophy,CodeXml,BriefcaseBusiness,Minus,CalendarDays,Layers,Swords,ChartNoAxesColumn,RefreshCw,Rocket,Pause,Play,Timer,ArrowRight,Check,ChevronLeft,ChevronRight,Compass} from 'lucide-react'
import Squads from './Squads'
import './quest.css'

function Inspiration(){
 const [i,set]=useState(0),[paused,pause]=useState(false),[hover,hold]=useState(false)
 useEffect(()=>{const id=requestAnimationFrame(()=>{pause(matchMedia('(prefers-reduced-motion: reduce)').matches);set(Math.floor(Math.random()*quotes.length))});return ()=>cancelAnimationFrame(id)},[])
 const bag=useRef<number[]>([])
 useEffect(()=>{
  if(paused||hover)return
  const clock=setInterval(()=>{
   if(document.hidden)return
   if(!bag.current.length)bag.current=quotes.map((_,j)=>j).filter(j=>j!==i)
   set(bag.current.splice(Math.floor(Math.random()*bag.current.length),1)[0])
  },7000)
  return ()=>clearInterval(clock)
 },[paused,hover,i])
 return <div className="qquote" onMouseEnter={()=>hold(true)} onMouseLeave={()=>hold(false)}><b aria-hidden>“</b><span key={i}>{quotes[i]}</span><b aria-hidden>”</b><button aria-label={paused?'Resume quotes':'Pause quotes'} onClick={()=>pause(!paused)}>{paused?<Play size={15}/>:<Pause size={15}/>}</button></div>
}
const defaults=['First internship','First job','Career switch']
const blank:State={answers:[],stage:'Student',tech:true,step:0,activeDays:5,days:{},saved:[],seen:[],custom:[],rest:[],done:[]}
const duration=(m:number)=>Math.floor(m/60)+'h '+m%60+'m'
const total=(d:Day)=>Object.values(d).reduce((n,v)=>n+v.minutes,0)
const sources={
 event:['EligibleIQ|/programs','Devpost|https://devpost.com','Devfolio|https://devfolio.co','Unstop|https://unstop.com','Hack2skill|https://hack2skill.com'],
 course:['NPTEL|https://nptel.ac.in','SWAYAM|https://swayam.gov.in','Microsoft Learn|https://learn.microsoft.com/training/','AWS Skill Builder|https://skillbuilder.aws'],
 dsa:['Striver’s A2Z sheet|https://takeuforward.org/strivers-a2z-dsa-course/strivers-a2z-dsa-course-sheet-2','Chai aur Code|https://chaicode.com','LeetCode|https://leetcode.com','CodeChef|https://www.codechef.com','HackerRank|https://www.hackerrank.com'],
 applied:['Smart Apply|/smart-apply'],replies:['Smart Apply|/smart-apply'],network:['Community|/community']
}
export default function Page(){
 const {authReady,canonicalIdentity:id,firebaseUser,profile,applications}=useFirebase()
 const owner=id.authenticated?id.canonicalUid:'guest'
 const call=useCallback(async(body:object)=>{
  const headers:Record<string,string>={'Content-Type':'application/json','x-expected-account-uid':owner||''}
  if(firebaseUser)headers.Authorization='Bearer '+await firebaseUser.getIdToken()
  const r=await fetch('/api/v1/users/me/quest',{method:'POST',headers,body:JSON.stringify(body)})
  if(!r.ok)throw Error(String(r.status))
  return r.json()
 },[owner,firebaseUser])
 const stage=profile.academicStage
 const track=stage?.startsWith('Early')||(!stage&&profile.experienceMonths>0)?tracks[2]:stage==='Recent Graduate'?tracks[1]:tracks[0]
 return <main className="quest">{authReady&&owner?<World key={owner} owner={owner} call={call} track={track} tech={/computer|software|coding|python|java|engineering|data science/i.test([profile.branch,profile.skills].join(' '))} applied={applications.filter(a=>a.appliedAt&&today(new Date(a.appliedAt))===today()).length}/>:<p>Opening your journey…</p>}</main>
}
function World({owner,call,track,tech,applied}:{owner:string,call:(body:object)=>Promise<any>,track:string,tech:boolean,applied:number}){
 const guest=owner==='guest',storage='eiq.quest1:'+owner
 const passport=useRef({track,tech})
 useEffect(()=>{passport.current={track,tech}},[track,tech])
 const [state,set]=useState<State>(),[error,fail]=useState(''),[busy,wait]=useState(false)
 const version=useRef('0'),lock=useRef(false)
 const [tab,go]=useState('Today'),[focus,show]=useState(false),[activity,pick]=useState('Coding'),[limit,time]=useState(25)
 const [date,choose]=useState(today()),[draft,edit]=useState<Day>({}),[index,advance]=useState(-2),[extra,type]=useState(''),[msg,say]=useState('')
 const [idea,roll]=useState(()=>ideas[Math.floor(Math.random()*ideas.length)].id)
 const [review,respond]=useState('')
 const [seen,remember]=useState<number[]>([])
 const [now,refresh]=useState(today())
 useEffect(()=>{const t=setInterval(()=>refresh(today()),30000);return ()=>clearInterval(t)},[])
 useEffect(()=>{
  let alive=true
  async function load(){
   try{
    const result=guest?{data:localStorage.getItem(storage),version:'0'}:await call({action:'load'})
    if(!alive)return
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
    if(location.hash.includes('.')&&loaded.step===5)go('Challenge')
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
   else version.current=(await call({action:'save',version:version.current,data})).version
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
 if(!state)return <p>{error||'Loading your plan…'}</p>
 const s=state,q=question(s),a=s.answers,goal=a[0],ready=s.step===5
 const path=plan(goal,s.tech),options=[...new Set([...path,...s.custom,...areas])]
 const [monday]=period('Week',0)
 const week=Object.entries(s.days).filter(([d])=>d>=monday&&d<=now)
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
 const names=Object.keys(draft),current=names[index],entry=draft[current]
 function patch(value:Partial<typeof entry>){edit({...draft,[current]:{...entry,...value}})}
 function begin(d=now){
  choose(d);edit({...s.days[d],...(d===now&&applied?{Applications:{...(s.days[d]?.Applications||{minutes:0,note:''}),count:Math.max(applied,s.days[d]?.Applications?.count||0)}}:{})});advance(-1);say('')
 }
 async function finish(rest=false){
  const days={...s.days}
  if(rest)delete days[date];else days[date]=draft
  if(await update({days,rest:[...s.rest.filter(x=>x!==date),...(rest?[date]:[])],custom:[...new Set([...s.custom,...names.filter(x=>!areas.includes(x))])]})){
   advance(-2);say(rest?'Rest day saved.':duration(total(draft))+' recorded for '+date+'.')
  }
 }
 return <div className="qframe">
 <nav aria-label="Career Quest"><div className="qbrand"><Compass/> Career Quest</div>
 {['Today','Level Up','Challenge','Insights'].map((t,i)=>{const Icon=[CalendarDays,Layers,Swords,ChartNoAxesColumn][i];return <button key={t} aria-pressed={tab===t} onClick={()=>{go(t);window.scrollTo({top:0})}}><Icon size={20}/><span>{t}</span></button>})}
 </nav>
 <div className="qcontent"><Inspiration/>

 {error&&<p role="alert">{error} <button onClick={()=>location.reload()}>Reload</button></p>}

 {tab==='Today'&&<>
 {ready&& <div className="qhero">
 <div><small>CAREER QUEST　 /　{ready?s.stage:'WELCOME'}</small>
 <h1>{ready?'Your week,':'Where are you'} <em>{ready?'in motion.':'headed?'}</em></h1>
 {ready?<><p>{goal} · {week.length} of {s.activeDays} active days</p><h3>{duration(mins)} / {a[1]}h</h3><progress value={mins} max={Number(a[1])*60}/>
 <div className="qrow"><button className="qmain" onClick={()=>{begin();setTimeout(()=>document.getElementById('daily')?.scrollIntoView({block:'center'}),50)}}>{s.days[now]?'Edit today':'Check in'} <ArrowRight size={17}/></button><button onClick={()=>{show(!focus);pick(path[0])}}><Timer size={17}/> Focus</button></div></>:<p>Five questions. A weekly plan built around your time, your goals and the work you enjoy.</p>}
 </div>
 <div className="qsky" data-active={week.length} aria-hidden><div className="qland"><i/><i/><i/><i/><i/><i/><Rocket size={55}/></div><b>{ready?path[0]:'Explore'}</b><b>{ready?path[1]:'Build'}</b></div>
 </div>}
 {msg&&<p role="status">{msg}</p>}
 {focus&&<section className="qrow"><select aria-label="Focus activity" value={activity} onChange={e=>pick(e.target.value)}>{options.map(o=><option key={o}>{o}</option>)}</select>
 {[25,45,60,90,0].map(n=><button key={n} aria-pressed={n===limit} onClick={()=>time(n)}>{n?n+'m':'Stopwatch'}</button>)}
 <label>Minutes <input type="number" min={0} max={1440} value={limit} onChange={e=>time(+e.target.value)}/></label>
 <button className="qmain" disabled={!Number.isInteger(limit)||limit<0||limit>1440} onClick={()=>{say(startFocus(owner,activity,limit)?'Timer started. Finish it to record your minutes.':'You already have a focus session open.');show(false)}}>Start</button></section>}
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
 {(!q.positive||q.key==='dsa')&&resource.length>0&&<div className="qrow">{resource.map(x=>{const [name,url]=x.split('|');return <a key={name} href={url} target="_blank" rel="noreferrer">{name} ↗</a>})}</div>}
 {q.key==='project'&&!q.positive&&project}</aside>}
 <div className="qrow qnext">{s.step>0&&<button disabled={busy} onClick={()=>update({step:s.step-1})}>Back</button>}<button className="qmain" disabled={busy||!valid} onClick={async()=>{
 const complete=s.step===4
 if(await update({step:s.step+1,checked:complete?now:s.checked,stageFlow:true,reviews:complete?{}:s.reviews})){
 window.scrollTo({top:0})
 }
 }}>{s.step===4?'Open my plan':'Continue'} <ArrowRight size={18}/></button></div>
 </section>:<>












 {index!==-2&&<section id="daily" key={index}>
 <div className="qrow"><input type="date" aria-label="Log date" max={now} value={date} onChange={e=>{if(e.target.value&&e.target.value<=now)begin(e.target.value)}}/><button onClick={()=>advance(-2)}>Cancel</button></div>
 {index===-1?<><h2>What did you work on?</h2><div className="qrow">{[...new Set([...options,...names])].map(o=><button key={o} aria-pressed={!!draft[o]} onClick={()=>{const next={...draft};if(next[o])delete next[o];else next[o]={minutes:0,count:0,note:''};edit(next)}}>{draft[o]&&<Check size={15}/>}{o}</button>)}</div>
 <div className="qrow"><input maxLength={45} value={extra} onChange={e=>type(e.target.value)} placeholder="Custom activity"/><button disabled={!extra.trim()||extra.trim() in draft} onClick={()=>{edit({...draft,[extra.trim()]:{minutes:0,count:0,note:''}});type('')}}>Add</button></div>
 <div className="qrow"><button disabled={!!s.days[date]} onClick={()=>finish(true)}>Rest day</button><button className="qmain" disabled={!names.length} onClick={()=>advance(0)}>Continue</button></div></>:<>
 <small>{index+1} / {names.length}</small><h2>{current} · how did it go?</h2>
 {current==='Applications'&&date===now&&<p>{applied} in Tracker. Include these in your total.</p>}
 {current==='Projects'&&s.project!==undefined&&<p>{library.get(s.project)?.title}</p>}
 <div className="qrow">{(['minutes','count'] as const).map(k=><label key={k}>{k==='minutes'?'Total minutes incl. timer':current==='Coding'?'Problems solved':current==='Applications'?'Total applications':'Completed items'} <input type="number" min={0} value={entry[k]||''} placeholder="0" onChange={e=>patch({[k]:+e.target.value})}/></label>)}
 <input placeholder={current==='Learning'?'What did you study?':'Topic, platform or milestone'} maxLength={120} value={entry.note} onChange={e=>patch({note:e.target.value})}/></div>
 {total(draft)>1440&&<p>Daily time exceeds 24 hours.</p>}
 <div className="qrow"><button onClick={()=>advance(index-1)}>Back</button><button className="qmain" disabled={busy||![entry.minutes,entry.count].every(n=>Number.isInteger(n)&&n>=0&&n<=9999)||(!entry.minutes&&!entry.count&&!entry.note.trim())||(index===names.length-1&&total(draft)>1440)} onClick={()=>index===names.length-1?finish():advance(index+1)}>{index===names.length-1?'Save day':'Next'}</button></div></>}
 </section>}
 {due&&index===-2&&<section><small>CAREER REVIEW</small><h2>{prompts[due][0]}</h2>
 <div className="qrow">{['Yes','No'].map(v=><button key={v} aria-pressed={review===v} onClick={()=>respond(v)}>{v}</button>)}</div>
 {review&&<aside><p>{prompts[due][review==='Yes'?1:2]}</p>
 {due==='project'&&review==='No'?project:due!=='project'&&<div className="qrow">{sources[due].map(x=>{const [name,url]=x.split('|');return <a key={name} href={url}>{name} ↗</a>})}</div>}
 <button onClick={async()=>{if(await update({reviews:{...s.reviews,[due]:{date:now,value:review}}}))respond('')}}>Save review</button></aside>}</section>}
 <section><small>WEEKLY DIRECTION</small><h2>{goal==='Other'?s.goalName:goal}</h2>
 <div className="qtiles">{path.map((p,i)=>{const m=week.reduce((n,[,d])=>n+(d[p]?.minutes||0),0),target=Math.round(+a[1]*60*(path.length-i)/(path.length*(path.length+1)/2));return <button key={p} onClick={()=>{pick(p);show(true);window.scrollTo(0,0)}}>{p}<strong>{duration(m)}</strong><progress value={m} max={target}/>Goal {duration(target)}</button>})}</div>
 <h3>Today</h3>{s.rest.includes(now)?'Rest day':Object.entries(s.days[now]||{}).map(([k,v])=><p key={k}>{k} · {duration(v.minutes)} {v.count?' · '+v.count:''} {v.note}</p>)}{!s.days[now]&&!s.rest.includes(now)&&<p>Your first session will appear here.</p>}
 </section></>}
 </>}
 {tab==='Level Up'&&<section><small>{s.stage} · {goal}</small><h2>What will you build next?</h2>{project}
 {(s.saved.length>0||s.project!==undefined)&&<details><summary>Your projects</summary>
 <div className="qrow">{[...new Set([...(s.project!==undefined?[s.project]:[]),...s.saved])].filter(j=>library.has(j)).map(j=><button key={j} onClick={()=>{roll(j);document.querySelector('.projectBrief')?.scrollIntoView({block:'start'})}}>{s.project===j?'Current · ':''}{library.get(j)?.title}</button>)}</div></details>}
 <h3>Career resources</h3>
 {(['course','dsa','event'] as const).filter(key=>s.tech||key!=='dsa').map(key=><details key={key}><summary>{{course:'Certifications',dsa:'Coding practice',event:'Competitions'}[key]}</summary><div className="qrow">{sources[key].map(x=>{const [name,url]=x.split('|');return <a key={name} href={url} target="_blank" rel="noreferrer">{name} ↗</a>})}</div></details>)}
 <h3>Your plan</h3><button onClick={async()=>{if(await update({step:0,answers:a.slice(0,2)})){go('Today');advance(-2);window.scrollTo({top:0})}}}>Retake assessment</button></section>}
 {tab==='Insights'&&<Insights s={s} open={d=>{begin(d);go('Today')}}/>}
 {tab==='Challenge'&&(guest?<section><a href="/sign-in">Sign in to share a challenge</a></section>:<Squads call={call} options={options} days={s.days}/>)}
 <details className="qsettings"><summary>Weekly goal · {goal} · {a[1]} hours</summary>
 <form className="qrow" key={goal+a[1]} onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;const data=new FormData(form);if(await update({answers:[String(data.get('goal')),String(data.get('hours')),...a.slice(2)],activeDays:Number(data.get('days')),tech:data.has('tech')}))form.closest('details')?.removeAttribute('open')}}>
 <label>Goal <select name="goal" defaultValue={goal}>{goals.filter(g=>g!=='Other'||!!s.goalName).map(g=><option key={g}>{g}</option>)}</select></label>
 <label>Hours <input type="number" name="hours" required min={1} max={168} defaultValue={a[1]}/></label>
 <label>Days <input type="number" name="days" required min={1} max={7} defaultValue={s.activeDays}/></label>
 <label><input name="tech" type="checkbox" defaultChecked={s.tech}/> Include coding</label>
 <button disabled={busy} className="qmain">Save goal</button></form></details>
  {guest&&<small>Saved in this browser only. <a href="/sign-in">Sign in</a> for a separate synced journey and squads.</small>}
 </div></div>
}

function Insights({s,open}:{s:State,open:(d:string)=>void}){
 const [kind,range]=useState('Week'),[offset,shift]=useState(0)
 const [start,end]=period(kind,offset)
 const rows=Object.entries(s.days).filter(([d])=>d>=start&&d<end).sort(([a],[b])=>b.localeCompare(a))
 const sum:Record<string,number>={}
 for(const [,day] of rows)for(const [name,e] of Object.entries(day))sum[name]=(sum[name]||0)+e.minutes
 const hours=Object.values(sum).reduce((a,b)=>a+b,0)
 const priorities=plan(s.answers[0],s.tech)
 const gap=priorities.slice(0,2).find(k=>!rows.some(([,d])=>d[k]))
 const budget=+s.answers[1]*60
 const effort=kind==='Week'&&rows.length>0?Math.round(hours*100/budget)+'% of your '+s.answers[1]+'h weekly plan. ':''
 const advice=rows.length<2?'A few more check-ins will help reveal a pattern.':gap?'Your goal is '+s.answers[0]+'. You logged '+duration(hours)+' but no '+gap.toLowerCase()+' sessions. Is that where you want to make room next week?':(sum.Learning||0)>hours*.7&&priorities.includes('Projects')?'Most of your time went into learning. Try applying one concept to a project before adding another course.':'You made space for both '+priorities.slice(0,2).join(' and ')+'. Which activity brought you closest to your goal?'
 return <section><div className="qrow">{['Week','Month','Quarter','Year'].map(k=><button key={k} aria-pressed={k===kind} onClick={()=>{range(k);shift(0)}}>{k}</button>)}</div>
 <div className="qrow"><button aria-label="Previous period" onClick={()=>shift(offset-1)}><ChevronLeft/></button>{kind} starting {start}<button aria-label="Next period" disabled={!offset} onClick={()=>shift(offset+1)}><ChevronRight/></button></div>
 <h2>{duration(hours)} · {rows.length} active days</h2><aside>{effort}{advice} {gap==='Applications'&&<a href="/smart-apply">Find roles ↗</a>}</aside>
 {Object.entries(sum).map(([k,v])=><div key={k}>{k} · {duration(v)}<progress value={v} max={hours||1}/></div>)}
 <h3>Activity history</h3>{rows.map(([d,day])=><details key={d}><summary>{d} · {duration(total(day))}</summary>{Object.entries(day).map(([k,v])=><p key={k}>{k} · {duration(v.minutes)} · {v.count} {v.note}</p>)}<button onClick={()=>open(d)}>Edit day</button></details>)}
 {s.rest.filter(d=>d>=start&&d<end).map(d=><p key={d}>{d} · Rest</p>)}
 </section>
}
