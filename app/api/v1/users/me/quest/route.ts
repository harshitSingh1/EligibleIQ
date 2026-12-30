import {normalizeInvite,shortCode} from '@/app/career-quest/invite'
import {statuses,reactions,publicActivity,tally,parseMission,type Social,type Mission} from '@/app/career-quest/social'
import {challengeDays} from '@/app/career-quest/minutes'
import type { NextRequest } from 'next/server'
import { randomBytes, createHash } from 'node:crypto'
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth'
import { getFirebaseAdminFirestore, parseBoundedJsonBody } from '@/lib/backend'

const key=()=>randomBytes(16).toString('hex')
const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
type Member=Social & {joined?:string,since?:string,name:string,photo?:string,github?:string,linkedin?:string,last?:number,days:Record<string,number>}
type Group={schedule?:string,name:string,activity:string,description?:string,sharing?:string,target?:number,start:string,end:string,owner:string,inviteCode?:string,token:string,removed?:string[],expires?:number|null,members:Record<string,Member>}
const date=(v:string)=>typeof v==="string"&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v)
const short=(x:string)=>typeof x==='string'&&x.trim().length>0&&x.length<=60

function scheduleFor(g:Group,day:string):Record<string,Mission>{
 const all:Record<string,Mission>=JSON.parse(g.schedule||'{}')
 return Object.fromEntries(Object.entries(all).filter(([d])=>d>=day&&d>=g.start&&d<=g.end))
}
export async function POST(req:NextRequest){
 const auth=await verifyStudentRequest(req)
 const uid=auth.identity?.uid
 if(!auth.authenticated||!uid||!auth.identity?.emailVerified)return reply(null,401)
 const parsed=await parseBoundedJsonBody<Record<string,string>>(req,650000)
 if(!parsed.ok||!parsed.data)return reply(null,400)
 const {action,id:requestedId,token,name,alias,activity,start,member,data,version}=parsed.data
 const {description,sharing,photo,github,linkedin}=parsed.data
 const {day,end:finish,status,note,vote}=parsed.data
 const body=parsed.data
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
  if(action==='load')return {version:revision,data:user?.data,hasGroups:ids.length>0}
  const identity=(gid:string)=>hash(gid+':'+uid)
  // Claim today's prompts atomically across tabs and devices. Never return future missions.
  if(action==='prompts'){
   const seen:string[]=user?.askDay===current&&Array.isArray(user?.asked)?user.asked:[]
   const unseen=ids.filter(gid=>!seen.includes(gid))
   const docs=unseen.length?await tx.getAll(...unseen.map(gid=>groups.doc(gid))):[]
   const prompts=[]
   for(const doc of docs){
    const g=doc.data() as Group|undefined
    if(!g?.members[identity(doc.id)]||current<g.start||current>g.end)continue
    const ask=scheduleFor(g,current)[current]?.ask
    if(ask)prompts.push({id:doc.id,name:g.name,ask,day:current})
   }
   if(prompts.length)tx.set(self,{askDay:current,asked:[...seen,...prompts.map(p=>p.id)]},{merge:true})
   return {prompts}
  }
  const logs=()=>user?.data?JSON.parse(user.data).days:{}
  if(action==='save'){
   // A response can be lost after commit. Only acknowledge identical retries.
   if(version!==revision)return typeof data==='string'&&user?.data===data?{version:revision}:409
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
   const migrations:string[]=[]
   const cleanup=new Map<string,Record<string,string|number>>()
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
     if(typeof g.expires==='number'){
      migrations.push(gid)
     }
     const schedule=scheduleFor(g,current)
     const patch:Record<string,string|number>={}
     if(g.inviteCode!==shortCode(g.token))patch.inviteCode=shortCode(g.token)
     if(g.schedule&&JSON.stringify(schedule)!==g.schedule)patch.schedule=JSON.stringify(schedule)
     for(const [k,m] of Object.entries(g.members)){
      if(m.note&&(m.until||0)<=Date.now()){
       m.note='';m.until=0
       if(k!==me||!updates.has(gid)){
        patch['members.'+k+'.note']=''
        patch['members.'+k+'.until']=0
       }
      }
     }
     if(Object.keys(patch).length)cleanup.set(gid,patch)
     const members=Object.fromEntries(Object.entries(g.members).map(([k,m])=>{
      const online=k===me||Date.now()-(m.last||0)<125000
      const days=Object.fromEntries(Object.entries(m.days).filter(([d])=>d>=g.start&&d<=g.end))
      return [k,{name:m.name,photo:m.photo,github:m.github,linkedin:m.linkedin,days,joined:m.joined,online,
       ...publicActivity(m,current,Date.now(),online),lastSeen:m.last?new Date(m.last+19800000).toISOString().slice(0,10):undefined}]
     }))
     list.push({name:g.name,description:g.description,start:g.start,end:g.end,sharing:g.sharing,activity:g.activity,owner:g.owner,
      members,id:gid,me,current,mission:schedule[current],schedule:g.owner===me?schedule:undefined,
      counts:tally(g.members,current),vote:mine.voteDay===current?mine.vote:undefined,
      token:current<=g.end&&(g.owner===me||g.sharing==='anyone')?g.token:undefined})
    }
   }
   for(const [gid,patch] of cleanup)tx.update(groups.doc(gid),patch)
   for(const gid of migrations)tx.update(groups.doc(gid),{expires:null})
   for(const [gid,m] of updates)tx.update(groups.doc(gid),{['members.'+identity(gid)]:m})
   if(ids.length!==list.length)tx.set(self,{ids:list.map(g=>g.id)},{merge:true})
   return {list}
  }
  if(action==='create'){
   if(ids.length>=12||!short(alias)||!short(name)||!['Coding','Projects','Networking'].includes(activity)||!['owner','anyone'].includes(sharing)||typeof description!=='string'||!description.trim()||description.length>320||!Number.isInteger(duration)||duration<1||duration>365||!date(start)||Math.abs(Date.now()-Date.parse(start))>2*86400000)return 400
   const end=new Date(Date.parse(start)+(duration-1)*86400000).toISOString().slice(0,10)
   const gid=key(),owner=identity(gid),secret=key()
   sync(newMember,{activity,start,end},logs())
   tx.create(groups.doc(gid),{name,description,sharing,activity,start,end,owner,token:secret,inviteCode:shortCode(secret),members:{[owner]:newMember}})
   tx.set(self,{ids:[...ids,gid]},{merge:true})
   return {}
  }
  let id=requestedId,secret=token,code=''
  const reject=(reason:string,status=400)=>({reason,status})
  if(action==='join'){
   const input=typeof body.code==='string'?body.code:requestedId==='join'?token:requestedId+'.'+token
   const normalized=typeof input==='string'?normalizeInvite(input):''
   if(!normalized)return reject('invalid')
   if(normalized.includes('.')){
    ;[id,secret]=normalized.split('.')
   }else{
    code=normalized
    let matches=await tx.get(groups.where('inviteCode','==',code).limit(2))
    if(matches.empty){
     // Pre-migration invites still work before the host opens the updated app.
     const prefix=code.toLowerCase()
     matches=await tx.get(groups.where('token','>=',prefix).where('token','<=',prefix+'\uf8ff').limit(2))
    }
    if(matches.empty)return reject('unknown',404)
    if(matches.size!==1)return reject('ambiguous',409)
    id=matches.docs[0].id
   }
  }
  if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))return 400
  const ref=groups.doc(id),me=identity(id)
  const g=(await tx.get(ref)).data() as Group|undefined
  if(!g)return action==='join'?reject('unknown',404):403
  if(action==='join'){
   if(code?shortCode(g.token)!==code:g.token!==secret)return reject('unknown',404)
   if(g.removed?.includes(me))return reject('removed',403)
   if(g.members[me]){
    if(!ids.includes(id))tx.set(self,{ids:[...ids,id]},{merge:true})
    return {alreadyJoined:true}
   }
   if(current>g.end)return reject('ended',410)
   if(!short(alias))return reject('name')
   if(Object.keys(g.members).length>=20)return reject('full',409)
   if(ids.length>=12&&!ids.includes(id))return reject('limit',409)
   {
    if(!g.inviteCode)g.inviteCode=shortCode(g.token)
    sync(newMember,g,logs())
    g.members[me]=newMember
    tx.set(self,{ids:[...ids,id]},{merge:true})
   }
  }else if(!g.members[me])return 403
  else if(action==='settings'&&me===g.owner){
   if(!date(start)||!date(finish)||finish<start||Date.parse(finish)-Date.parse(start)>=365*86400000||
      !['owner','anyone'].includes(sharing)||!short(name)||typeof description!=='string'||description.length>320)return 400
   if(Object.keys(scheduleFor(g,current)).some(d=>d<start||d>finish))return 409
   Object.assign(g,{start,end:finish,sharing,name,description})
  }else if(action==='note'){
   if(typeof note!=='string'||Array.from(note).length>100)return 400
   Object.assign(g.members[me],{note:note.trim(),until:note.trim()?Date.now()+86400000:0})
  }else if(action==='status'){
   if(!statuses.includes(status))return 400
   Object.assign(g.members[me],{status:status==='Online'?'':status,statusDay:current})
  }else if(action==='mission'&&me===g.owner){
   if(!date(day)||day<current||day<g.start||day>g.end)return 400
   const schedule=scheduleFor(g,current)
   if(body.remove==='yes')delete schedule[day]
   else{
    const mission=parseMission(body)
    if(!mission)return 400
    schedule[day]=mission
   }
   if(day===current&&body.remove==='yes')for(const m of Object.values(g.members)){delete m.vote;delete m.voteDay}
   g.schedule=JSON.stringify(schedule)
  }else if(action==='react'){
   if(day!==current||!scheduleFor(g,current)[current]||!reactions.includes(vote))return 400
   Object.assign(g.members[me],{vote,voteDay:current})
  }else if(action==='links'){
   if((github&&!links.github)||(linkedin&&!links.linkedin))return 400
   Object.assign(g.members[me],links)
  }else if(action==='leave'){
   tx.set(self,{ids:ids.filter(x=>x!==id)},{merge:true})
   if(me===g.owner){tx.delete(ref);return {}}
   delete g.members[me]
  }else if(g.owner===me&&(action==='rotate'||(action==='remove'&&member!==me&&Object.hasOwn(g.members,member)))){
   if(action==='remove'){
    delete g.members[member]
    g.removed=[...(g.removed||[]),member]
   }else{
    g.token=key()
    g.inviteCode=shortCode(g.token)
    delete g.removed
    delete g.expires
   }
  }else return 403
  tx.set(ref,g)
  return {}
 })
 if(typeof result==='object'&&'reason' in result)return reply({reason:result.reason},result.status)
 return typeof result==='number'?reply(null,result):reply(result)
 }catch{return reply(null,503)}
}
