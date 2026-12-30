'use client'
import {useState,useEffect,useRef,useCallback} from 'react'
import {normalizeInvite,shortCode,joinErrors} from './invite'
import {useFirebase} from '@/components/FirebaseProvider'
import {today,period,type Day} from './plan'
import {reactions,statuses,parseMission,type Mission,type Social} from './social'
import {Heading2,Bold,List,Eye,SquarePen,MessageCircleMore,MessageCircle,X,CodeXml,Boxes,Users,Link2,Copy,ChevronDown,Plus,Github,Linkedin,Flag,Trophy,RefreshCw} from 'lucide-react'
import './challenge.css'

type Member=Social & {joined?:string,lastSeen?:string,name:string,photo?:string,online:boolean,days:Record<string,number>,github?:string,linkedin?:string}
type Group={id:string,name:string,description?:string,sharing?:string,activity:string,start:string,end:string,me:string,owner:string,token?:string,current:string,mission?:Mission,schedule?:Record<string,Mission>,vote?:string,counts:number[],members:Record<string,Member>}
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
 useEffect(()=>{
  const deadlines=list.flatMap(g=>Object.values(g.members).map(m=>m.until||0)).filter(t=>t>now)
  if(!deadlines.length)return
  const timeout=setTimeout(()=>tick(Date.now()),Math.max(0,Math.min(...deadlines)-Date.now()+10))
  return ()=>clearTimeout(timeout)
 },[list,now])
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
   const value=normalizeInvite(hash)||sessionStorage.getItem(inviteKey)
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
   const result=await call({action,...fields})
   if(action==='links'){
    const {github,linkedin}=fields as {github:string,linkedin:string}
    try{await saveProfile({githubUrl:github,linkedInUrl:linkedin});setEditing('')}
    catch{await refresh();say('Group updated. Passport sync failed. Save again to retry.');return}
   }
   if(action==='join'||action==='create'){
    invite('');sessionStorage.removeItem(inviteKey);choose('')
   }
   try{await refresh()}catch{say(action==='join'?'Joined successfully. Reload to view your challenge.':'Saved. Reload to see the latest changes.');return true}
   if(result?.alreadyJoined){say('You’re already in this challenge.');return true}
   if(action==='settings')setInfo('')
   if(action==='react'||action==='status')return true
   say(({join:'You’re in!',create:'Challenge created. Your invite is ready.',links:'Social links updated.',rotate:'New invite ready. The old code is disabled.'} as Record<string,string>)[action]||'Challenge updated.')
   return true
  }catch(error){
   const reason=error instanceof Error?error.message:''
   say(action==='join'?(joinErrors[reason]||'Couldn’t connect to the challenge. Please try again.'):action==='links'?'Use a full GitHub or LinkedIn profile URL.':'Couldn’t update this challenge. Refresh and try again.')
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
 {mode==='join'?<form onSubmit={e=>{e.preventDefault();if(guest){sessionStorage.setItem(inviteKey,code);location.assign('/sign-in');return}const raw=normalizeInvite(code);if(!raw){say(joinErrors.invalid);return}act('join',{code:raw,alias,photo})}}>
 <label>Invite code<input required placeholder="Enter 12 characters or paste a link" value={code} onChange={e=>invite(normalizeInvite(e.target.value)||e.target.value.trim())}/></label>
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
 const day=g.current
 const metric=g.activity==='Networking'?'All logged time':g.activity==='Projects'?'Projects + hackathons':'Coding time'
 const value=g.token?shortCode(g.token):''
 const length=1+(Date.parse(g.end)-Date.parse(g.start))/86400000
 const mine=g.members[me]
 return <section className="challengeCard" key={id}>
 <div className="challengeMeta">
 <small><Flag size={14}/> {label(g.activity)} · {length} {length===1?'day':'days'} · {entries.length} / 20 members{day>g.end?' · Finished':''}</small>
 <button aria-label="Edit challenge and status" aria-expanded={info===id} aria-controls={'info-'+id} onClick={()=>setInfo(info===id?'':id)}><SquarePen size={19}/></button>
 </div>
 {info===id&&<div className="chPanel" id={'info-'+id}>
 <p>{pretty(g.start)} – {pretty(g.end)} · {g.sharing==='anyone'?'Members can invite':'Host invites only'} · {metric}</p>
 <div className="qrow">{statuses.map((status,i)=><button key={status} disabled={busy} aria-pressed={mine.status===status} onClick={()=>act('status',{id,status})}><i className={'statusDot dot'+i}/>{status}</button>)}</div>
 {owner===me&&<form onSubmit={e=>{
  e.preventDefault()
  const fields=Object.fromEntries(new FormData(e.currentTarget))
  if(Object.keys(g.schedule||{}).some(d=>d<String(fields.start)||d>String(fields.end))){say('Remove missions outside these dates first.');return}
  act('settings',{id,...fields})
 }}>
 <label>Name<input name="name" required maxLength={60} defaultValue={g.name}/></label>
 <label>Description<textarea name="description" maxLength={320} defaultValue={g.description}/></label>
 <div className="qrow"><label>Starts<input required type="date" name="start" defaultValue={g.start}/></label>
 <label>Ends<input required type="date" name="end" defaultValue={g.end}/></label>
 <label>Invitations<select name="sharing" defaultValue={g.sharing||'owner'}><option value="owner">Host invites only</option><option value="anyone">Members can invite</option></select></label>
 <button className="qmain" disabled={busy}>Save changes</button></div></form>}
 <div className="qrow">
 {owner===me&&day<=g.end&&<button disabled={busy} onClick={()=>{if(confirm('Disable the current invite and create another?'))act('rotate',{id})}}><RefreshCw size={16}/>Reset Code</button>}
 <button className="exitGroup" disabled={busy} onClick={()=>{if(confirm(owner===me?'Delete this challenge for everyone?':'Leave and remove your shared progress?'))act('leave',{id})}}>{owner===me?'Delete Challenge':'Leave Challenge'}</button>
 </div></div>}
 <div className="chTitle"><h2>{g.name}</h2>
 {g.token&&<><button title="Copy Invite Link" aria-label="Copy Invite Link" onClick={()=>copy(location.origin+'/career-quest#'+value)}><Link2 size={17}/><span>Copy Invite Link</span></button>
 <button title="Copy Code" aria-label="Copy Code" onClick={()=>copy(value)}><Copy size={16}/><span>Copy Code</span></button></>}</div>
 {g.description&&<p>{g.description}</p>}
 <SocialBoard g={g} busy={busy} act={act} key={id+day}/>
 <div className="roster">{entries.map(([key,u])=>{
 const weekly=Object.entries(u.days).reduce((sum,[d,v])=>d>=monday&&d<=day?sum+v:sum,0)
 const ago=u.lastSeen?Math.round((Date.parse(day)-Date.parse(u.lastSeen))/86400000):null
 const note=u.until&&u.until>now?u.note:''
 return <div key={key} className="member">
 {key===me&&day<=g.end&&<AvatarNote note={note||''} busy={busy} save={text=>act('note',{id,note:text})}/>}
 {note&&<div className="noteBubble">{note}</div>}
 <details>
 <summary><span className="portrait" data-status={statuses.indexOf(u.status||'')} title={u.status}>{u.name.slice(0,1).toUpperCase()}
 {u.photo&&(
 // eslint-disable-next-line @next/next/no-img-element
 <img alt="" src={u.photo} referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}}/>
 )}</span>
 <span className="memberIdentity"><strong>{u.name}{note&&key!==me&&<MessageCircle size={14} aria-label="Has a note"/>}{key===me?' (you)':''}</strong>
 <small>{u.joined?'Joined '+pretty(u.joined):owner===key?'Host since '+pretty(g.start):'Member'}</small>
 </span><span className="memberToday">Today · {hours(u.days[day]||0)}<ChevronDown size={16}/></span></summary>
 <div className="memberInfo">
 {u.status&&<p><i className={'statusDot dot'+statuses.indexOf(u.status)}/> {u.status}</p>}
 <small>{u.online?'Last seen today':ago===null?'Last seen unknown':'Last seen '+(ago<=0?'today':ago===1?'yesterday':ago+' days ago')}</small>
 <p>This week · {hours(weekly)}</p>
 {(u.github||u.linkedin)&&<div className="qrow">{u.github&&<a aria-label="GitHub profile" href={u.github} rel="noreferrer" target="_blank"><Github/></a>}{u.linkedin&&<a aria-label="LinkedIn profile" href={u.linkedin} rel="noreferrer" target="_blank"><Linkedin/></a>}</div>}
 {key===me&&<button aria-expanded={editing===id} onClick={()=>setEditing(editing===id?'':id)}>{editing===id?'Cancel':u.github||u.linkedin?'Edit links':'Add links'}</button>}
 {key===me&&editing===id&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);act('links',{id,github:String(f.get('github')).trim(),linkedin:String(f.get('linkedin')).trim()})}}>
 <label>GitHub<input name="github" type="url" placeholder={profile.githubUrl||'https://github.com/…'} defaultValue={u.github??profile.githubUrl??''}/></label>
 <label>LinkedIn<input name="linkedin" type="url" placeholder={profile.linkedInUrl||'https://linkedin.com/in/…'} defaultValue={u.linkedin??profile.linkedInUrl??''}/></label>
 <button disabled={busy}>Save to Passport & group</button><p>Clearing a link removes it from both.</p></form>}
 </div></details>
 {owner===me&&key!==me&&<button className="removeMember" aria-label={'Remove '+u.name} disabled={busy} onClick={()=>{if(confirm('Remove '+u.name+' from this challenge? They can rejoin with the current invite. Reset the code to disable it.'))act('remove',{id,member:key})}}><X size={15}/></button>}
 </div>
 })}</div>

 </section>
 })}
 </div>
}

const examples=['Finally understood recursion 😭','Anyone up for a hackathon?','Stuck on sliding window. Help!','Got my first interview call!','Grinding DSA till midnight.']
function SocialBoard({g,busy,act}:{g:Group,busy:boolean,act:(action:string,fields:object)=>Promise<boolean|undefined>}){
 const {current,id,mission,me,owner}=g
 const [panel,toggle]=useState('')
 const [date,choose]=useState(current<g.start?g.start:current)
 const [error,warn]=useState('')
 const scheduled=g.schedule?.[date]
 async function save(action:string,fields:object){
  if(await act(action,{id,...fields}))toggle('')
 }
 if(current>g.end)return null
 if(!mission&&owner!==me)return null
 return <article className="dailyMission">
 <div className="padTitle">
 {owner===me?<button aria-expanded={panel==='mission'} onClick={()=>{warn('');toggle(panel==='mission'?'':'mission')}}><SquarePen size={17}/>Today’s mission</button>:<strong>Today’s mission</strong>}
 <time dateTime={current}>{pretty(current)}</time>
 </div>
 {!mission&&!panel&&<p className="padHint">Try “Solve two array problems together.” Tap the pencil to write or schedule a mission.</p>}
 {panel==='mission'&&owner===me&&<div className="chPanel">
 <label>Mission date · IST<input type="date" value={date} min={current<g.start?g.start:current} max={g.end} onChange={e=>{choose(e.target.value);warn('')}}/></label>
 <div className="qrow">{Object.keys(g.schedule||{}).sort().map(d=><button key={d} aria-pressed={date===d} onClick={()=>{choose(d);warn('')}}>{pretty(d)}</button>)}</div>
 {date>=current&&date>=g.start&&date<=g.end&&<form key={date} onSubmit={e=>{
  e.preventDefault()
  const inputs=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>
  if(!parseMission(inputs)){warn('Enter a short mission with up to five valid HTTPS links.');return}
  save('mission',{day:date,...inputs})
 }}>
 <MissionEditor mission={scheduled}/>
 {error&&<p role="alert">{error}</p>}
 <div className="qrow"><button disabled={busy} className="qmain">{scheduled?'Update mission':date===current?'Post mission':'Schedule mission'}</button>
 {scheduled&&<button type="button" disabled={busy} onClick={()=>{if(confirm('Remove this mission?'))save('mission',{day:date,remove:'yes'})}}>Remove mission</button>}</div>
 </form>}</div>}
 {mission&&!panel&&<>
 <MissionText body={missionBody(mission)}/>
 {mission.ask&&<p className="askSummary"><MessageCircleMore size={17}/>{mission.ask}</p>}
 <div className="qrow voteRow">{reactions.map((vote,i)=><button key={vote} aria-label={vote+' · '+g.counts[i]} disabled={busy} aria-pressed={g.vote===vote} onClick={()=>act('react',{id,vote,day:current})}><span key={String(g.vote===vote)}>{vote}</span>{g.counts[i]||null}</button>)}</div>
 </>}
 </article>
}

function missionBody(m?:Mission){
 if(!m)return ''
 return m.body??['# '+m.heading,m.paragraph,...m.bullets.map(x=>'- '+x),...m.links].filter(Boolean).join('\n')
}
function inline(text:string){
 return text.split(/(\[[^\]]+\]\(https:\/\/[^\s)]+\)|https:\/\/[^\s)]+|\*\*[^*]+\*\*)/gi).map((part,i)=>{
  if(part.startsWith('**')&&part.endsWith('**'))return <strong key={i}>{part.slice(2,-2)}</strong>
  const link=part.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/i)
  const url=link?.[2]||part
  if(/^https:\/\//i.test(url)){
   try{
    const u=new URL(url)
    if(u.protocol==='https:'&&!u.username&&!u.password)return <a key={i} href={u.href} title={u.href} rel="noreferrer" target="_blank">{link?.[1]||u.hostname} ↗</a>
   }catch{return part}
  }
  return part
 })
}
function MissionText({body}:{body:string}){
 return <div className="missionText">{body.split('\n').map((line,i)=>{
  if(/^#{1,3} /.test(line))return <h3 key={i}>{inline(line.replace(/^#+ /,''))}</h3>
  if(/^[-*] /.test(line))return <div key={i} className="missionPoint">{inline(line.slice(2))}</div>
  return <p key={i}>{inline(line)||null}</p>
 })}</div>
}
function MissionEditor({mission}:{mission?:Mission}){
 const [asking,toggleAsk]=useState(Boolean(mission?.ask))
 const [ask,setAsk]=useState(mission?.ask||'')
 const [example,rotateExample]=useState(0)
 const suggestions=['Did you complete this challenge today?', 'Don’t break today’s streak', 'Finish the project by today']
 useEffect(()=>{
  if(!asking||ask)return
  const tick=setInterval(()=>rotateExample(n=>(n+1)%3),3500)
  return ()=>clearInterval(tick)
 },[asking,ask])
 const [body,write]=useState(()=>missionBody(mission))
 const [preview,show]=useState(false)
 const box=useRef<HTMLTextAreaElement>(null)
 function format(kind:string){
  const el=box.current
  if(!el)return
  let a=el.selectionStart,b=el.selectionEnd
  const selection=body.slice(a,b)
  let replacement='',start=a,end=b
  if(kind==='Link'){
   const address=window.prompt('Paste an HTTPS link',selection.startsWith('https://')?selection:'https://')?.trim()
   if(!address)return
   const label=selection&&!selection.startsWith('https://')?selection:'Link text'
   replacement='['+label+']('+address.replaceAll(')','%29')+')'
   start=a+1;end=start+label.length
  }else if(kind==='Bold'){
   replacement='**'+(selection||'Bold text')+'**'
   start=a+2;end=a+replacement.length-2
  }else{
   a=body.slice(0,a).lastIndexOf('\n')+1
   const prefix=kind==='Heading'?'# ':'- '
   const lines=body.slice(a,b).split('\n')
   const clear=lines.every(line=>line.startsWith(prefix))
   replacement=lines.map(line=>(clear?'':prefix)+line.replace(/^(?:#{1,3}|-|\*) /,'')).join('\n')
   start=end=a+replacement.length
  }
  write(body.slice(0,a)+replacement+body.slice(b))
  requestAnimationFrame(()=>{el.focus();el.setSelectionRange(start,end)})
 }
 return <div className="missionPad">
 <div role="group" aria-label="Format mission">
 {['Heading','Bold','Bullets','Link'].map((name,i)=>{
  const Icon=[Heading2,Bold,List,Link2][i]
  return <button key={name} title={name} aria-label={name} type="button" disabled={preview} onMouseDown={e=>e.preventDefault()} onClick={()=>format(name)}><Icon size={17}/></button>
 })}
 <button type="button" aria-pressed={asking} onClick={()=>toggleAsk(!asking)}><MessageCircleMore size={16}/>Ask?</button>
 <button type="button" aria-pressed={preview} onClick={()=>show(!preview)}><Eye size={15}/>{preview?'Edit':'Preview'}</button>
 </div>
 {asking&&<label className="askEditor">Remind everyone to complete the task
 <input name="ask" autoFocus required maxLength={180} pattern={'.*\\S.*'} placeholder={suggestions[example]} value={ask} onChange={e=>setAsk(e.target.value)}/>
 <small>Shown once to each member on the mission date · {ask.length}/180</small></label>}
 <textarea hidden={preview} name="body" ref={box} aria-label="Mission text" rows={6} placeholder="What’s the plan for today?" value={body} onChange={e=>write(e.target.value)}/>
 {preview&&<MissionText body={body}/>}
 </div>
}

function AvatarNote({note,busy,save}:{note:string,busy:boolean,save:(text:string)=>Promise<boolean|undefined>}){
 const [panel,toggle]=useState('')
 const [draft,write]=useState('')
 const [example,rotate]=useState(0)
 useEffect(()=>{
  if(!panel)return
  const timer=setInterval(()=>rotate(n=>(n+1)%examples.length),3500)
  return ()=>clearInterval(timer)
 },[panel])
 async function commit(text:string){
  if(await save(text))toggle('')
 }
 return <>
 <button className="avatarThought" aria-label={note?'Edit note':'Add note'} title={note?'Edit note':'Add note'} aria-expanded={!!panel} onClick={()=>{write(note);toggle(panel?'':'note')}}><MessageCircleMore size={19}/></button>
 {panel==='note'&&<form className="chPanel noteEditor" onKeyDown={e=>{if(e.key==="Escape")toggle("")}} onSubmit={e=>{e.preventDefault();commit(draft)}}>
 <label>Group note · 24 hours<input autoFocus value={draft} onChange={e=>write(Array.from(e.target.value).slice(0,100).join(''))} placeholder={examples[example]}/></label>
 <div className="qrow"><small>{Array.from(draft).length}/100</small><button className="qmain" disabled={busy||!draft.trim()}>Save note</button>
 {note&&<button type="button" disabled={busy} onClick={()=>commit('')}>Remove note</button>}<button type="button" onClick={()=>toggle('')}>Cancel</button></div></form>}
 </>
}
