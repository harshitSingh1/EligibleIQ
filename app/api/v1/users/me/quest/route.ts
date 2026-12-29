import {challengeDays} from '@/app/career-quest/minutes'
import type { NextRequest } from 'next/server'
import { randomBytes, createHash } from 'node:crypto'
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth'
import { getFirebaseAdminFirestore, parseBoundedJsonBody } from '@/lib/backend'

const key=()=>randomBytes(16).toString('hex')
const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
type Member={joined?:string,since?:string,name:string,photo?:string,github?:string,linkedin?:string,last?:number,days:Record<string,number>}
type Group={name:string,activity:string,description?:string,sharing?:string,target?:number,start:string,end:string,owner:string,token:string,expires:number,members:Record<string,Member>}
const date=(v:string)=>/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v)
const short=(x:string)=>typeof x==='string'&&x.trim().length>0&&x.length<=60

export async function POST(req:NextRequest){
 const auth=await verifyStudentRequest(req)
 const uid=auth.identity?.uid
 if(!auth.authenticated||!uid||!auth.identity?.emailVerified)return reply(null,401)
 const parsed=await parseBoundedJsonBody<Record<string,string>>(req,650000)
 if(!parsed.ok||!parsed.data)return reply(null,400)
 const {action,id,token,name,alias,activity,start,member,data,version}=parsed.data
 const {description,sharing,photo,github,linkedin}=parsed.data
 const duration=Number(parsed.data.duration)
 const safeLink=(v:string,pattern:RegExp)=>typeof v==='string'&&v.length<=500&&pattern.test(v)?v:''
 const picture=safeLink(photo,/^https:\/\/lh[0-9]\.googleusercontent\.com\/[^\s]+$/)
 const links={
  github:safeLink(github,/^https:\/\/(?:www\.)?github\.com\/[\w-]+\/?$/i),
  linkedin:safeLink(linkedin,/^https:\/\/(?:www\.)?linkedin\.com\/in\/[\w%.-]+\/?$/i)
 }
 const current=new Date(Date.now()+19800000).toISOString().slice(0,10)
 const newMember:Member={joined:current,since:current,...{name:alias,photo:picture,last:Date.now(),days:{}}}
 function sync(m:Member,g:Pick<Group,'activity'|'start'|'end'>,logs:Parameters<typeof challengeDays>[1]){
  m.since??=current
  const from=m.since>g.start?m.since:g.start
  m.days={...Object.fromEntries(Object.entries(m.days).filter(([d])=>d<from)),...challengeDays(g.activity,logs,from,current<g.end?current:g.end)}
 }
 try{
 const db=getFirebaseAdminFirestore()!
 const self=db.collection('careerQuestPrivate').doc(hash(uid))
 const groups=db.collection('careerQuestSquads')
 const result=await db.runTransaction(async tx=>{
  const user=(await tx.get(self)).data()
  const ids:string[]=user?.ids||[]
  const revision=user?.version||'0'
  if(action==='load')return {version:revision,data:user?.data}
  const identity=(gid:string)=>hash(gid+':'+uid)
  const logs=()=>user?.data?JSON.parse(user.data).days:{}
  if(action==='save'){
   if(version!==revision)return 409
   if(typeof data!=='string'||!data.startsWith('{')||!JSON.parse(data)?.days)return 400
   const days=JSON.parse(data).days
   const docs=ids.length?await tx.getAll(...ids.map(gid=>groups.doc(gid))):[]
   for(const doc of docs){
    const g=doc.data() as Group|undefined,me=identity(doc.id)
    if(!g?.members[me])continue
    const m=g.members[me],before=JSON.stringify(m.days)
    sync(m,g,days)
    if(before!==JSON.stringify(m.days)||!m.last||Date.now()-m.last>55000)
     tx.update(doc.ref,{['members.'+me]:{...m,last:Date.now()}})
   }
   const next=key()
   tx.set(self,{data,version:next},{merge:true})
   return {version:next}
  }
  if(action==='list'){
   const list=[]
   const updates=new Map<string,Member>()
   const days=logs()
   for(const gid of ids){
    const g=(await tx.get(groups.doc(gid))).data() as Group|undefined
    const me=identity(gid)
    if(g?.members[me]){
     const mine=g.members[me]
     if(!mine.since||Date.now()-(mine.last||0)>55000){
      sync(mine,g,days)
      mine.last=Date.now()
      updates.set(gid,mine)
     }
     const {token:secret,...safe}=g
     const members=Object.fromEntries(Object.entries(g.members).map(([k,{last,...m}])=>[k,{...m,lastSeen:last?new Date(last+19800000).toISOString().slice(0,10):undefined,online:k===me||Date.now()-(last||0)<125000}]))
     list.push({...safe,members,id:gid,me,token:g.owner===me||g.sharing==='anyone'?secret:undefined})
    }
   }
   for(const [gid,m] of updates)tx.update(groups.doc(gid),{['members.'+identity(gid)]:m})
   if(ids.length!==list.length)tx.set(self,{ids:list.map(g=>g.id)},{merge:true})
   return {list}
  }
  if(action==='create'){
   if(ids.length>=12||!short(alias)||!short(name)||!['Coding','Projects','Networking'].includes(activity)||!['owner','anyone'].includes(sharing)||typeof description!=='string'||!description.trim()||description.length>320||!Number.isInteger(duration)||duration<1||duration>365||!date(start)||Math.abs(Date.now()-Date.parse(start))>2*86400000)return 400
   const end=new Date(Date.parse(start)+(duration-1)*86400000).toISOString().slice(0,10)
   const gid=key(),owner=identity(gid)
   sync(newMember,{activity,start,end},logs())
   tx.create(groups.doc(gid),{name,description,sharing,activity,start,end,owner,token:key(),expires:Date.now()+604800000,members:{[owner]:newMember}})
   tx.set(self,{ids:[...ids,gid]},{merge:true})
   return {}
  }
  if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))return 400
  const ref=groups.doc(id),me=identity(id)
  const g=(await tx.get(ref)).data() as Group|undefined
  if(!g)return 403
  if(action==='join'){
   if(Date.now()>Date.parse(g.end)+2*86400000||token!==g.token||Date.now()>g.expires||!short(alias)||ids.length>=12||Object.keys(g.members).length>=20)return 403
   if(!g.members[me]){
    if(current>g.end)return 403
    sync(newMember,g,logs())
    g.members[me]=newMember
    tx.set(self,{ids:[...ids,id]},{merge:true})
   }
  }else if(!g.members[me])return 403
  else if(action==='links'){
   if((github&&!links.github)||(linkedin&&!links.linkedin))return 400
   Object.assign(g.members[me],links)
  }else if(action==='leave'){
   tx.set(self,{ids:ids.filter(x=>x!==id)},{merge:true})
   if(me===g.owner){tx.delete(ref);return {}}
   delete g.members[me]
  }else if(g.owner===me&&(action==='rotate'||(action==='remove'&&member!==me&&Object.hasOwn(g.members,member)))){
   if(action==='remove')delete g.members[member]
   g.token=key()
   g.expires=Date.now()+604800000
  }else return 403
  tx.set(ref,g)
  return {}
 })
 return typeof result==='number'?reply(null,result):reply(result)
 }catch{return reply(null,503)}
}
