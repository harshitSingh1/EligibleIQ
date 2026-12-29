'use client'
import {useState,useEffect,useCallback,useRef} from 'react'
import {useFirebase} from '@/components/FirebaseProvider'
import {timerKey,startFocus} from '@/components/QuestTimer'
import {prompts,areas,tracks,goals,plan,today,question,period,type State,type Day} from './plan'
import {quotes} from './quotes'
import ideas from './ideas.json'
import {Rocket,Pause,Play,Shuffle,Timer,ArrowRight,Check,ChevronLeft,ChevronRight,Compass} from 'lucide-react'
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
 return <div className="qquote" onMouseEnter={()=>hold(true)} onMouseLeave={()=>hold(false)}><Compass size={18}/><span key={i}>{quotes[i]}</span><button aria-label={paused?'Resume quotes':'Pause quotes'} onClick={()=>pause(!paused)}>{paused?<Play size={15}/>:<Pause size={15}/>}</button></div>
}
const blank:State={answers:[],stage:'Student',tech:true,step:0,activeDays:5,days:{},saved:[],seen:[],custom:[],rest:[],done:[]}
const duration=(m:number)=>Math.floor(m/60)+'h '+m%60+'m'
const total=(d:Day)=>Object.values(d).reduce((n,v)=>n+v.minutes,0)
const sources={
 event:['EligibleIQ|/programs','Devpost|https://devpost.com','Devfolio|https://devfolio.co','Unstop|https://unstop.com','Hack2skill|https://hack2skill.com'],
 course:['NPTEL|https://nptel.ac.in','SWAYAM|https://swayam.gov.in','Microsoft Learn|https://learn.microsoft.com/training/','AWS Skill Builder|https://skillbuilder.aws'],
 dsa:['Striver’s sheet|https://takeuforward.org','Chai aur Code|https://chaicode.com','LeetCode|https://leetcode.com','CodeChef|https://www.codechef.com','HackerRank|https://www.hackerrank.com'],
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
 return <main className="quest"><Inspiration/>{authReady&&owner?<World key={owner} owner={owner} call={call} track={track} tech={/computer|software|coding|python|java|engineering|data science/i.test([profile.branch,profile.skills].join(' '))} applied={applications.filter(a=>a.appliedAt&&today(new Date(a.appliedAt))===today()).length}/>:<p>Opening your journey…</p>}</main>
}
function World({owner,call,track,tech,applied}:{owner:string,call:(body:object)=>Promise<any>,track:string,tech:boolean,applied:number}){
 const guest=owner==='guest',storage='eiq.quest1:'+owner
 const [state,set]=useState<State>(),[error,fail]=useState(''),[busy,wait]=useState(false)
 const version=useRef('0'),lock=useRef(false)
 const [tab,go]=useState('Today'),[focus,show]=useState(false),[activity,pick]=useState('Coding'),[limit,time]=useState(25)
 const [date,choose]=useState(today()),[draft,edit]=useState<Day>({}),[index,advance]=useState(-2),[extra,type]=useState(''),[msg,say]=useState('')
 const [topic,filter]=useState('All'),[idea,roll]=useState(()=>Math.floor(Math.random()*200))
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
    const loaded=result.data?JSON.parse(result.data):{...blank,stage:track,tech}
    const draft=JSON.parse(sessionStorage.getItem(storage+'draft')||'null')
    if(draft&&draft.version===version.current&&loaded.step===draft.step&&loaded.step<5)Object.assign(loaded,draft.values)
    set(loaded)
    if(location.hash.includes('.')&&loaded.step===5)go('Squads')
   }catch{if(alive)fail('Couldn’t open your progress. Sign in with a verified account or reload.')}
  }
  load()
  return ()=>{alive=false}
 },[owner])
 useEffect(()=>{
  if(state&&state.step<5){
   const {answers,stage,tech,activeDays,step,goalName}=state
   sessionStorage.setItem(storage+'draft',JSON.stringify({step,version:version.current,values:{answers,stage,tech,activeDays,goalName}}))
  }else if(state)sessionStorage.removeItem(storage+'draft')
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
 const answer=(v:string)=>set({...s,answers:v===a[s.step]?a:[...a.slice(0,s.step),v]})
 const valid=s.step===0&&goal==='Other'?!!s.goalName?.trim():s.step===1||q.numeric?q.value!==''&&Number.isInteger(+q.value)&&+q.value>=(s.step===1?1:0)&&+q.value<=(q.key==='replies'?+a[2]:s.step===1?168:9999):!!q.value
 const resource=sources[q.key as keyof typeof sources]||[]
 const domains=['Health','Agriculture','Finance','Education','Cities','Sustainability','Transport','Digital safety','Disaster response','Tourism']
 function shuffle(domain=topic){
  const pool=ideas.map((_,j)=>j).filter(j=>domain==='All'||domains[Math.floor(j/20)]===domain)
  let list=pool.filter(j=>!seen.includes(j)&&j!==idea)
  let last=seen
  if(!list.length){list=pool.filter(j=>j!==idea);last=[]}
  const next=list[Math.floor(Math.random()*list.length)]
  roll(next);remember([...last,idea])
 }
 const project=<div className="qidea" key={idea}><div className="qrow"><select aria-label="Project field" value={topic} onChange={e=>{filter(e.target.value);shuffle(e.target.value)}}>{['All',...domains].map(d=><option key={d}>{d}</option>)}</select><button onClick={()=>shuffle()}><Shuffle size={16}/> Another idea</button></div>
 <h3>{ideas[idea]}</h3><p>{domains[Math.floor(idea/20)]} · {idea%3===0?'Prototype a dashboard using sample data and compare two scenarios.':idea%3===1?'Design a mobile prototype focused on one person’s experience.':'Build a simulation with fictional inputs and measure how well it works.'}</p>
 <div className="qrow"><button onClick={()=>update({project:idea,saved:[...new Set([...s.saved,idea])]})}>{s.project===idea?'Current project':'Start project'}</button><button onClick={()=>update({saved:s.saved.includes(idea)?s.saved.filter(x=>x!==idea):[...s.saved,idea]})}>{s.saved.includes(idea)?'Unsave':'Save idea'}</button></div></div>
 const due=(['project','course','event','dsa'] as const).find(k=>{
  if(!s.checked||s.stage!=='Student'||goal==='Competitive exams'||(!s.tech&&k==='dsa'))return false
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
 return <>
 {guest&&<small>Saved in this browser only. <a href="/sign-in">Sign in</a> for a separate synced journey and squads.</small>}
 {error&&<p role="alert">{error} <button onClick={()=>location.reload()}>Reload</button></p>}
 {ready&&<nav>{['Today','My Journey','Squads','Insights'].map(t=><button key={t} aria-pressed={tab===t} onClick={()=>go(t)}>{t}</button>)}</nav>}
 {tab==='Today'&&<>
 <div className="qhero">
 <div><small>CAREER QUEST　 /　{ready?s.stage:'WELCOME'}</small>
 <h1>{ready?'Your week,':'Where are you'} <em>{ready?'in motion.':'headed?'}</em></h1>
 {ready?<><p>{goal} · {week.length} of {s.activeDays} active days</p><h3>{duration(mins)} / {a[1]}h</h3><progress value={mins} max={Number(a[1])*60}/>
 <div className="qrow"><button className="qmain" onClick={()=>{begin();setTimeout(()=>document.getElementById('daily')?.scrollIntoView({block:'center'}),50)}}>{s.days[now]?'Edit today':'Check in'} <ArrowRight size={17}/></button><button onClick={()=>{show(!focus);pick(path[0])}}><Timer size={17}/> Focus</button></div></>:<p>Five questions. A weekly plan built around your time, your goals and the work you enjoy.</p>}
 </div>
 <div className="qsky" data-active={week.length} aria-hidden><div className="qland"><i/><i/><i/><i/><i/><i/><Rocket size={55}/></div><b>{ready?path[0]:'Explore'}</b><b>{ready?path[1]:'Build'}</b></div>
 </div>
 {msg&&<p role="status">{msg}</p>}
 {focus&&<section className="qrow"><select aria-label="Focus activity" value={activity} onChange={e=>pick(e.target.value)}>{options.map(o=><option key={o}>{o}</option>)}</select>
 {[25,45,60,90,0].map(n=><button key={n} aria-pressed={n===limit} onClick={()=>time(n)}>{n?n+'m':'Stopwatch'}</button>)}
 <label>Minutes <input type="number" min={0} max={1440} value={limit} onChange={e=>time(+e.target.value)}/></label>
 <button className="qmain" disabled={!Number.isInteger(limit)||limit<0||limit>1440} onClick={()=>{say(startFocus(owner,activity,limit)?'Timer started. Finish it to record your minutes.':'You already have a focus session open.');show(false)}}>Start</button></section>}
 {!ready?<section key={s.step}>
 <small>YOUR PLAN　 {s.step+1} / 5</small><progress value={s.step+1} max={5}/>
 {s.step===0&&<div className="qrow"><label>Stage <select value={s.stage} onChange={e=>set({...s,stage:e.target.value,answers:a.slice(0,2)})}>{tracks.map(t=><option key={t}>{t}</option>)}</select></label><label><input type="checkbox" checked={s.tech} onChange={e=>set({...s,tech:e.target.checked,answers:a.slice(0,2)})}/> Include coding</label></div>}
 <h2>{q.title}</h2>
 {s.step===1||q.numeric?<div className="qrow"><input autoFocus aria-label={q.title} type="number" min={s.step===1?1:0} placeholder="Enter a number" value={q.value} onChange={e=>answer(e.target.value)}/>
 {s.step===1&&<label>Across <select value={s.activeDays} onChange={e=>set({...s,activeDays:+e.target.value})}>{[1,2,3,4,5,6,7].map(n=><option key={n}>{n}</option>)}</select> days</label>}{q.value&&!valid&&<span>{q.key==='replies'?'Use a number up to '+a[2]:s.step===1?'Choose 1–168 whole hours':'Enter a whole number from 0 to 9999'}</span>}</div>:
 <div className="qrow">{(s.step===0?goals:['Yes','No']).map(v=><button key={v} aria-pressed={q.value===v} onClick={()=>answer(v)}>{v}</button>)}</div>}
 {s.step===0&&goal==='Other'&&<input placeholder="Describe your goal" maxLength={65} value={s.goalName||''} onChange={e=>set({...s,goalName:e.target.value})}/>}
 {valid&&<aside key={q.value} aria-live="polite"><p>{q.feedback}</p>
 {(!q.positive||q.key==='dsa')&&<div className="qrow">{resource.map(x=>{const [name,url]=x.split('|');return <a key={name} href={url} target="_blank" rel="noreferrer">{name} ↗</a>})}</div>}
 {q.key==='project'&&!q.positive&&project}</aside>}
 <div className="qrow">{s.step>0&&<button onClick={()=>update({step:s.step-1})}>Back</button>}<button className="qmain" disabled={busy||!valid} onClick={()=>update({step:s.step+1,checked:s.step===4?now:s.checked})}>{s.step===4?'Open my plan':'Continue'} <ArrowRight size={16}/></button></div>
 </section>:<>
 {index!==-2&&<section id="daily" key={index}>
 <div className="qrow"><input type="date" aria-label="Log date" max={now} value={date} onChange={e=>{if(e.target.value&&e.target.value<=now)begin(e.target.value)}}/><button onClick={()=>advance(-2)}>Cancel</button></div>
 {index===-1?<><h2>What did you work on?</h2><div className="qrow">{[...new Set([...options,...names])].map(o=><button key={o} aria-pressed={!!draft[o]} onClick={()=>{const next={...draft};if(next[o])delete next[o];else next[o]={minutes:0,count:0,note:''};edit(next)}}>{draft[o]&&<Check size={15}/>}{o}</button>)}</div>
 <div className="qrow"><input maxLength={45} value={extra} onChange={e=>type(e.target.value)} placeholder="Custom activity"/><button disabled={!extra.trim()||extra.trim() in draft} onClick={()=>{edit({...draft,[extra.trim()]:{minutes:0,count:0,note:''}});type('')}}>Add</button></div>
 <div className="qrow"><button disabled={!!s.days[date]} onClick={()=>finish(true)}>Rest day</button><button className="qmain" disabled={!names.length} onClick={()=>advance(0)}>Continue</button></div></>:<>
 <small>{index+1} / {names.length}</small><h2>{current} · how did it go?</h2>
 {current==='Applications'&&date===now&&<p>{applied} in Tracker. Include these in your total.</p>}
 {current==='Projects'&&s.project!==undefined&&<p>{ideas[s.project]}</p>}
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
 {tab==='My Journey'&&<section><small>{s.stage} · {goal}</small><h2>Choose your next project</h2>{project}
 {s.saved.map(j=><button key={j} onClick={()=>{roll(j);filter('All')}}>{s.project===j?'Current · ':''}{ideas[j]}</button>)}
 <h3>Career resources</h3>
 {(['course','dsa','event'] as const).filter(key=>s.tech||key!=='dsa').map(key=><details key={key}><summary>{{course:'Certifications',dsa:'Coding practice',event:'Competitions'}[key]}</summary><div className="qrow">{sources[key].map(x=>{const [name,url]=x.split('|');return <a key={name} href={url} target="_blank" rel="noreferrer">{name} ↗</a>})}</div></details>)}
 <h3>Your plan</h3><button onClick={async()=>{if(await update({step:0})){go('Today');advance(-2)}}}>Change goal or retake assessment</button></section>}
 {tab==='Insights'&&<Insights s={s} open={d=>{begin(d);go('Today')}}/>}
 {tab==='Squads'&&(guest?<section><a href="/sign-in">Sign in to share a challenge</a></section>:<Squads call={call} options={options} days={s.days}/>)}
 </>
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
 const advice=rows.length<2?'A few more check-ins will help reveal a pattern.':gap?'Your goal is '+s.answers[0]+'. You logged '+duration(hours)+' but no '+gap.toLowerCase()+' sessions. Is that where you want to make room next week?':(sum.Learning||0)>hours*.7&&priorities.includes('Projects')?'Most of your time went into learning. Try applying one concept to a project before adding another course.':'You made space for both '+priorities.slice(0,2).join(' and ')+'. Which activity brought you closest to your goal?'
 return <section><div className="qrow">{['Week','Month','Quarter','Year'].map(k=><button key={k} aria-pressed={k===kind} onClick={()=>{range(k);shift(0)}}>{k}</button>)}</div>
 <div className="qrow"><button aria-label="Previous period" onClick={()=>shift(offset-1)}><ChevronLeft/></button>{kind} starting {start}<button aria-label="Next period" disabled={!offset} onClick={()=>shift(offset+1)}><ChevronRight/></button></div>
 <h2>{duration(hours)} · {rows.length} active days</h2><aside>{advice} {gap==='Applications'&&<a href="/smart-apply">Find roles ↗</a>}</aside>
 {Object.entries(sum).map(([k,v])=><div key={k}>{k} · {duration(v)}<progress value={v} max={hours||1}/></div>)}
 <h3>Activity history</h3>{rows.map(([d,day])=><details key={d}><summary>{d} · {duration(total(day))}</summary>{Object.entries(day).map(([k,v])=><p key={k}>{k} · {duration(v.minutes)} · {v.count} {v.note}</p>)}<button onClick={()=>open(d)}>Edit day</button></details>)}
 {s.rest.filter(d=>d>=start&&d<end).map(d=><p key={d}>{d} · Rest</p>)}
 </section>
}
