'use client'
import {useEffect,useRef,useState} from 'react'
import {useFirebase} from './FirebaseProvider'
import {GripVertical,Pause,Play,Minimize2,Maximize2,Check,X} from 'lucide-react'
import {usePathname} from 'next/navigation'

type Timer={activity:string,start:number,elapsed:number,limit:number,paused:boolean,id:string}
export const timerKey=(id:string)=>'eiq.focus.1:'+id
export const elapsed=(t:Timer)=>Math.min(t.limit||86400000,t.elapsed+(t.paused?0:Math.max(0,Date.now()-t.start)))
export function startFocus(owner:string,activity:string,minutes:number){
 const k=timerKey(owner)
 if(localStorage.getItem(k))return false
 localStorage.setItem(k,JSON.stringify({activity,limit:minutes*60000,elapsed:0,start:Date.now(),id:crypto.randomUUID(),paused:false}))
 window.dispatchEvent(new Event('focuschange'))
 return true
}
export default function QuestTimer(){
 const {canonicalIdentity:id,authReady}=useFirebase()
 if(!authReady)return null
 const owner=id.authenticated?id.canonicalUid:'guest'
 return owner?<Clock key={owner} owner={owner}/>:null
}
function Clock({owner}:{owner:string}){
 const k=timerKey(owner),path=usePathname()
 const [t,set]=useState<Timer>(),[,tick]=useState(0),[mini,fold]=useState(true)
 const [pos,move]=useState<number[]>(),drag=useRef<number[]>([])
 const box=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  const read=()=>{set(JSON.parse(localStorage.getItem(k)||'null'));move(JSON.parse(localStorage.getItem(k+'pos')||'null'))}
  const open=()=>{read();fold(false)}
  read()
  window.addEventListener('storage',read);window.addEventListener('focuschange',open)
  return ()=>{window.removeEventListener('storage',read);window.removeEventListener('focuschange',open)}
 },[k])
 useEffect(()=>{const id=requestAnimationFrame(()=>fold(true));return ()=>cancelAnimationFrame(id)},[path])
 useEffect(()=>{
  if(!t)return
  const fit=()=>move(p=>p&&bound(p[0],p[1]))
  fit();window.addEventListener('resize',fit)
  const interval=setInterval(()=>tick(n=>n+1),1000)
  return ()=>{clearInterval(interval);window.removeEventListener('resize',fit)}
 },[t,mini])
 function bound(x:number,y:number){
  return [Math.max(6,Math.min(x,innerWidth-(box.current?.offsetWidth||250)-6)),Math.max(6,Math.min(y,innerHeight-(box.current?.offsetHeight||120)-10))]
 }
 if(!t)return null
 const ms=elapsed(t),done=t.limit>0&&ms>=t.limit
 const sec=Math.ceil((t.limit?t.limit-ms:ms)/1000)
 function update(finish=false,discard=false){
  if(!t||localStorage.getItem(k)!==JSON.stringify(t))return
  if(finish){
   if(!discard){
    const pending=JSON.parse(localStorage.getItem(k+'log')||'[]')
    pending.push({id:t.id,activity:t.activity,minutes:Math.round(ms/60000),at:Date.now()})
    localStorage.setItem(k+'log',JSON.stringify(pending))
   }
   localStorage.removeItem(k);set(undefined);window.dispatchEvent(new Event('questlog'))
  }else{
   const next={...t,paused:!t.paused,elapsed:ms,start:Date.now()}
   set(next);localStorage.setItem(k,JSON.stringify(next))
  }
 }
 return <div ref={box} role="region" aria-label="Focus timer" style={{position:'fixed',zIndex:65,...(pos?{left:pos[0],top:pos[1]}:{right:12,bottom:'max(20px,env(safe-area-inset-bottom))'}),background:'#30205b',color:'white',borderRadius:24,boxShadow:'0 10px 32px #27134644',padding:10,maxWidth:'96vw',fontSize:14}}>
 {!mini&&<div style={{margin:'8px auto',width:116,height:116,padding:6,borderRadius:'50%',background:'conic-gradient(#83efd4 '+(100*ms/(t.limit||3600000))+'%,#605099 0)'}}><div style={{borderRadius:'50%',height:'100%',background:'#30205b',display:'grid',placeItems:'center',textAlign:'center',overflowWrap:'anywhere',overflow:'hidden'}}>{done?'Time’s up':t.activity}</div></div>}
 <div style={{display:'flex',alignItems:'center',gap:10,fontVariantNumeric:'tabular-nums'}}>
 <span style={{touchAction:'none',cursor:'grab'}} onPointerDown={e=>{const r=box.current!.getBoundingClientRect();drag.current=[e.clientX-r.left,e.clientY-r.top];e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))move(bound(e.clientX-drag.current[0],e.clientY-drag.current[1]))}} onPointerUp={e=>{const p=bound(e.clientX<innerWidth/2?8:innerWidth,e.clientY-drag.current[1]);move(p);localStorage.setItem(k+'pos',JSON.stringify(p))}}><GripVertical/></span>
 <strong>{Math.floor(sec/60)}:{String(sec%60).padStart(2,'0')}</strong>
 {!done&&<button aria-label={t.paused?'Resume':'Pause'} onClick={()=>update()}>{t.paused?<Play/>:<Pause/>}</button>}
 <button title="Save minutes to Career Quest" aria-label="Finish and save" onClick={()=>update(true)}><Check/></button>
 <button aria-label="Toggle timer size" onClick={()=>fold(!mini)}>{mini?<Maximize2/>:<Minimize2/>}</button>
 {!mini&&<button aria-label="Discard session" onClick={()=>{if(confirm('Discard this session?'))update(true,true)}}><X/></button>}
 </div></div>
}
