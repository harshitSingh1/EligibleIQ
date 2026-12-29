'use client'
import { useState,useEffect } from 'react'
import {today,type Day} from './plan'
type Group={id:string,name:string,activity:string,start:string,end:string,target:number,me:string,owner:string,token?:string,expires:number,members:Record<string,{name:string,days:Record<string,number>}>}
export default function Squads({call,days,options}:{call:(body:object)=>Promise<any>,days:Record<string,Day>,options:string[]}){
 const [list,set]=useState<Group[]>([]),[note,say]=useState(''),[busy,wait]=useState(false)
 const [alias,nick]=useState(''),[name,title]=useState(''),[code,invite]=useState(''),[activity,pick]=useState(options[0])
 const [target,goal]=useState(300),[end,until]=useState(''),[day,date]=useState(today())
 async function act(action='list',fields:object={}){
  wait(true);say('')
  try{
   if(action!=='list')await call({action,...fields})
   set((await call({action:'list'})).list)
   if(action==='join')invite('')
  }catch{say('Couldn’t update squads. Check your connection, membership and invite code.')}
  finally{wait(false)}
 }
 const [opened]=useState(()=>Date.now())
 useEffect(()=>{
  const start=setTimeout(()=>{act();invite(location.hash.slice(1));history.replaceState(null,'',location.pathname+location.search)},0)
  return ()=>clearTimeout(start)
 },[])
 return <><section><h2>Work together</h2><p>Only your nickname and the minutes you publish for this challenge are shared. Members can see each other’s shared dates. Invite codes last seven days.</p>
 <input placeholder="Squad nickname" maxLength={30} value={alias} onChange={e=>nick(e.target.value)}/>
 <div className="qrow"><input value={code} onChange={e=>invite(e.target.value.trim().split('#').pop()||'')} placeholder="Invite link or code"/>
 <button disabled={busy||!alias.trim()||!code} onClick={()=>act('join',{id:code.split('.')[0],token:code.split('.')[1],alias})}>Join</button></div>
 <details><summary>Create a challenge</summary><div className="qrow"><input placeholder="Challenge name" maxLength={55} value={name} onChange={e=>title(e.target.value)}/>
 <select aria-label="Shared activity" value={activity} onChange={e=>pick(e.target.value)}>{options.map(o=><option key={o}>{o}</option>)}</select>
 <label>Goal in minutes <input type="number" min={1} value={target} onChange={e=>goal(+e.target.value)}/></label>
 <label>Finish by <input type="date" min={today()} value={end} onChange={e=>until(e.target.value)}/></label>
 <button className="qmain" disabled={busy||!alias.trim()||!name.trim()||!end||target<1} onClick={()=>act('create',{name,alias,activity,target,start:today(),end})}>Create</button></div></details>
 <button disabled={busy} onClick={()=>act()}>Refresh</button> <span role="status">{note}</span></section>
 {list.map(g=>{
 const {id,me,owner}=g,m=days[day]?.[g.activity]?.minutes||0
 const link=location.origin+'/career-quest#'+id+'.'+g.token
 return <section key={id}><small>{g.activity} · {g.start} — {g.end}</small><h2>{g.name}</h2>
 {Object.entries(g.members).map(([key,u])=>{
 const minutes=Object.values(u.days).reduce((a,b)=>a+b,0)
 return <details key={key}><summary>{u.name} {key===me?'(you)':''} · {minutes}/{g.target} min<progress max={g.target} value={minutes}/></summary>
 {Object.entries(u.days).sort().map(([d,v])=><p key={d}>{d} · {v} min</p>)}
 {owner===me&&key!==me&&<button disabled={busy} onClick={()=>act('remove',{id,member:key})}>Remove and reset invite</button>}</details>
 })}
 <div className="qrow"><input type="date" aria-label="Share date" min={g.start} max={g.end<today()?g.end:today()} value={day} onChange={e=>date(e.target.value)}/>
 <button disabled={busy||!m||day<g.start||day>g.end} onClick={()=>act('share',{id,day,minutes:m})}>Share {m} min of {g.activity}</button>
 {g.members[me].days[day]&&<button disabled={busy} onClick={()=>act('share',{id,day,minutes:0})}>Unshare this day</button>}</div>
 <div className="qrow">{owner===me&&<><button disabled={g.expires<opened} onClick={()=>navigator.clipboard.writeText(link).then(()=>say('Invite copied'),()=>prompt('Copy link',link))}>Copy invite</button><button disabled={busy} onClick={()=>act('rotate',{id})}>Reset invite</button></>}
 <button disabled={busy} onClick={()=>{if(confirm(owner===me?'Delete this squad for everyone?':'Leave this squad and remove your progress?'))act('leave',{id})}}>{owner===me?'Delete squad':'Leave'}</button></div></section>
 })}</>
}