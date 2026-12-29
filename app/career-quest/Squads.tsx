'use client'
import {useState,useEffect,useRef,useCallback} from 'react'
import {useFirebase} from '@/components/FirebaseProvider'
import {today,period,type Day} from './plan'
import {CircleHelp,X,CodeXml,Boxes,Users,Link2,Copy,ChevronDown,Plus,Github,Linkedin,Flag,Trophy,RefreshCw} from 'lucide-react'
import './challenge.css'

type Member={joined?:string,lastSeen?:string,name:string,photo?:string,online:boolean,days:Record<string,number>,github?:string,linkedin?:string}
type Group={id:string,name:string,description?:string,sharing?:string,activity:string,start:string,end:string,me:string,owner:string,token?:string,expires:number,members:Record<string,Member>}
const types=['Coding','Projects','Networking']
const label=(v:string)=>v==='Projects'?'Project':v
const hours=(n:number)=>Math.floor(n/60)+'h '+n%60+'m'
const pretty=(day:string)=>new Date(day+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'})
const inviteKey='eligibleiq.pending.challenge'
export default function Squads({guest,call,days}:{guest:boolean,call:(body:object)=>Promise<any>,days:Record<string,Day>}){
 const {profile,saveProfile,authenticatedUserSummary:user,firebaseUser}=useFirebase()
 const alias=(user?.displayName||profile.displayName||'Member').trim().slice(0,60)||'Member'
 const photo=firebaseUser?.uid===user?.uid?firebaseUser?.photoURL:''
 const [list,set]=useState<Group[]>([]),[note,say]=useState(''),[busy,wait]=useState(false)
 const [mode,choose]=useState(''),[code,invite]=useState(''),[activity,pick]=useState(types[0])
 const [everyone,allow]=useState(false),[now,tick]=useState(()=>Date.now())
 const [info,setInfo]=useState(''),[editing,setEditing]=useState('')
 const serial=useRef(0)
 const refresh=useCallback(async()=>{
  if(guest)return
  const seq=++serial.current
  const result=await call({action:'list'})
  if(seq===serial.current){set(result.list);tick(Date.now())}
 },[call,guest])
 useEffect(()=>{
  const load=()=>{
   if(!document.hidden)refresh().catch(()=>say('Couldn’t load challenges. Sign in with a verified account and try again.'))
  }
  const init=setTimeout(()=>{
   const hash=location.hash.slice(1)
   const value=hash.includes('.')?hash:sessionStorage.getItem(inviteKey)
   if(value){invite(value);choose('join');if(guest)sessionStorage.setItem(inviteKey,value);else sessionStorage.removeItem(inviteKey)}
   if(hash)history.replaceState(null,'',location.pathname+location.search)
   load()
  },0)
  const interval=setInterval(load,60000)
  document.addEventListener('visibilitychange',load)
  return ()=>{clearTimeout(init);clearInterval(interval);document.removeEventListener('visibilitychange',load)}
 },[refresh,guest,days])
 async function act(action:string,fields:object={}){
  if(busy)return
  wait(true);say('')
  try{
   await call({action,...fields})
   if(action==='links'){
    const {github,linkedin}=fields as {github:string,linkedin:string}
    try{await saveProfile({githubUrl:github,linkedInUrl:linkedin});setEditing('')}
    catch{await refresh();say('Group updated. Passport sync failed. Save again to retry.');return}
   }
   if(action==='join'||action==='create'){
    invite('');sessionStorage.removeItem(inviteKey);choose('')
   }
   await refresh()
   say(({join:'You’re in!',create:'Challenge created. Your invite is ready.',links:'Social links updated.',rotate:'New invite ready. The old code is disabled.'} as Record<string,string>)[action]||'Challenge updated.')
  }catch{
   say(action==='join'?'Check the code. It may have expired or the group may be full.':action==='links'?'Use a full GitHub or LinkedIn profile URL.':'Couldn’t update this challenge. Refresh and try again.')
  }finally{wait(false)}
 }
 async function copy(value:string){
  try{await navigator.clipboard.writeText(value);say('Copied to clipboard.')}catch{prompt('Copy your invite',value)}
 }
 return <div className="challenges">
 <section className="chIntro">
 <div className="medal" aria-hidden><Trophy/><i/><i/></div>
 <small>BETTER TOGETHER</small>
 <h1>Let’s do a <em>30-day challenge</em> together!</h1>
 <p>Working through a DSA sheet, building a project with your team or looking to meet like-minded people? Create a challenge and share an invite with anyone you’d like to join.</p>
 <div className="qrow">{['Join challenge','Create challenge'].map((name,i)=><button key={name} className={i?'qmain':''} aria-expanded={mode===(i?'create':'join')} onClick={()=>{const next=i?'create':'join';choose(mode===next?'':next);say('')}}>{i?<Plus size={18}/>:<Link2 size={18}/>}{name}</button>)}</div>
 </section>
 {mode&&<section className="chForm"><h2>{mode==='join'?'Join challenge':'Create challenge'}</h2>
 <>
 <p>Members see your name, profile picture, recent activity status and automatic daily totals from the day you join. Coding counts coding time, Projects includes hackathons, and Networking counts all logged time. Notes stay private.</p>
 {mode==='join'?<form onSubmit={e=>{e.preventDefault();if(guest){sessionStorage.setItem(inviteKey,code);location.assign('/sign-in');return}const [id,token]=code.split('.');act('join',{id,token,alias,photo})}}>
 <label>Invite code<input required placeholder="Paste a code or invite link" value={code} onChange={e=>invite(e.target.value.trim().split('#').pop()||'')}/></label>
 <button className="qmain" disabled={busy||!code}>{guest?'Sign in to join':'Join'}</button></form>:
 <form onSubmit={e=>{e.preventDefault();if(guest){location.assign('/sign-in');return}const f=new FormData(e.currentTarget);act('create',{name:f.get('name'),description:f.get('description'),duration:f.get('duration'),start:today(),activity,alias,photo,sharing:everyone?'anyone':'owner'})}}>
 {guest&&<p><a href="/sign-in">Sign in</a> before filling this out to save your challenge.</p>}
 <label>Challenge name<input name="name" required maxLength={60} placeholder="30 days of problem solving"/></label>
 <label>Description<textarea name="description" required rows={2} maxLength={320} placeholder="What will you work on together?"/></label>
 <fieldset><legend>Type</legend><div className="qrow">{types.map((type,i)=>{const Icon=[CodeXml,Boxes,Users][i];return <button type="button" key={type} aria-pressed={activity===type} onClick={()=>pick(type)}><Icon size={18}/>{label(type)}</button>})}</div></fieldset>
 <label>Duration in days <input name="duration" type="number" min={1} max={365} required defaultValue={30}/></label>
 <fieldset><legend>Who can share invitations?</legend><div className="qrow">{['Anyone can share','Only you can share'].map((v,i)=><label key={v}><input type="radio" name="sharing" checked={everyone===(i===0)} onChange={()=>allow(i===0)}/> {v}</label>)}</div></fieldset>
 <button className="qmain" disabled={busy}>{guest?'Sign in to create':'Create'}</button></form>}</></section>}
 {note&&<div className="chNotice" role="status">{note}<button aria-label="Dismiss message" onClick={()=>say('')}>×</button></div>}
 {list.slice().reverse().map(g=>{
 const {me,id,owner}=g
 const entries=Object.entries(g.members).sort(([a,x],[b,y])=>Number(b===me)-Number(a===me)||Number(y.online)-Number(x.online)||x.name.localeCompare(y.name))
 const [monday]=period('Week',0)
 const day=today()
 const metric=g.activity==='Networking'?'All logged time':g.activity==='Projects'?'Projects + hackathons':'Coding time'
 const value=id+'.'+g.token
 const length=1+(Date.parse(g.end)-Date.parse(g.start))/86400000
 const expired=now>g.expires
 return <section className="challengeCard" key={id}>
 <div className="challengeMeta">
 <small><Flag size={14}/> {label(g.activity)} · {length} {length===1?'day':'days'} · {entries.length} / 20 members{day>g.end?' · Finished':''}</small>
 <button aria-label="Challenge details" aria-expanded={info===id} aria-controls={'info-'+id} onClick={()=>setInfo(info===id?'':id)}><CircleHelp size={19}/></button>
 </div>
 <p id={'info-'+id} hidden={info!==id}>{pretty(g.start)} – {pretty(g.end)} · {g.sharing==='anyone'?'Members can invite':'Host invites only'} · {metric}</p>
 <h2>{g.name}</h2>{g.description&&<p>{g.description}</p>}
 <div className="qrow challengeActions">
 <button className="exitGroup" disabled={busy} onClick={()=>{if(confirm(owner===me?'Delete this challenge for everyone?':'Leave and remove your shared progress?'))act('leave',{id})}}>{owner===me?'Delete Challenge':'Leave Challenge'}</button>
 {g.token&&day<=g.end&&<>
 {!expired&&<><button onClick={()=>copy(location.origin+'/career-quest#'+value)}><Link2 size={17}/>Copy Invite Link</button><button className="copyCode" onClick={()=>copy(value)}><Copy size={16}/>Copy Code</button></>}
 {owner===me&&<button disabled={busy} onClick={()=>{if(expired||confirm('Disable your current code and create another?'))act('rotate',{id})}}><RefreshCw size={16}/>Reset Code</button>}
 <small className="expires">{expired?'Code expired':'Code expires '+pretty(today(new Date(g.expires)))}</small></>}
 </div>
 <div className="roster">{entries.map(([key,u])=>{
 const weekly=Object.entries(u.days).reduce((sum,[d,v])=>d>=monday&&d<=day?sum+v:sum,0)
 const ago=u.lastSeen?Math.round((Date.parse(day)-Date.parse(u.lastSeen))/86400000):null
 return <div key={key} className="member"><details>
 <summary><span className="portrait" data-online={u.online}>{u.name.slice(0,1).toUpperCase()}
 {u.photo&&(
 // eslint-disable-next-line @next/next/no-img-element
 <img alt="" src={u.photo} referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}}/>
 )}</span>
 <span className="memberIdentity"><strong>{u.name}{key===me?' (you)':''}</strong>
 <small>{u.joined?'Joined '+pretty(u.joined):owner===key?'Host since '+pretty(g.start):'Member'}</small>
 </span><span className="memberToday">Today · {hours(u.days[day]||0)}<ChevronDown size={16}/></span></summary>
 <div className="memberInfo">
 <small>{u.online?'Last seen today':ago===null?'Last seen unknown':'Last seen '+(ago<=0?'today':ago===1?'yesterday':ago+' days ago')}</small>
 <p>This week · {hours(weekly)}</p>
 {(u.github||u.linkedin)&&<div className="qrow">{u.github&&<a aria-label="GitHub profile" href={u.github} rel="noreferrer" target="_blank"><Github/></a>}{u.linkedin&&<a aria-label="LinkedIn profile" href={u.linkedin} rel="noreferrer" target="_blank"><Linkedin/></a>}</div>}
 {key===me&&<button aria-expanded={editing===id} onClick={()=>setEditing(editing===id?'':id)}>{editing===id?'Cancel':u.github||u.linkedin?'Edit links':'Add links'}</button>}
 {key===me&&editing===id&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);act('links',{id,github:String(f.get('github')).trim(),linkedin:String(f.get('linkedin')).trim()})}}>
 <label>GitHub<input name="github" type="url" placeholder={profile.githubUrl||'https://github.com/…'} defaultValue={u.github??profile.githubUrl??''}/></label>
 <label>LinkedIn<input name="linkedin" type="url" placeholder={profile.linkedInUrl||'https://linkedin.com/in/…'} defaultValue={u.linkedin??profile.linkedInUrl??''}/></label>
 <button disabled={busy}>Save to Passport & group</button><p>Clearing a link removes it from both.</p></form>}
 </div></details>
 {owner===me&&key!==me&&<button className="removeMember" aria-label={'Remove '+u.name} disabled={busy} onClick={()=>{if(confirm('Remove '+u.name+' and reset the invite?'))act('remove',{id,member:key})}}><X size={15}/></button>}
 </div>
 })}</div>

 </section>
 })}
 </div>
}
