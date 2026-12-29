import type { NextRequest } from 'next/server'
import { randomBytes, createHash } from 'node:crypto'
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth'
import { getFirebaseAdminFirestore, parseBoundedJsonBody } from '@/lib/backend'

const key=()=>randomBytes(16).toString('hex')
const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
type Member={name:string,days:Record<string,number>}
type Group={name:string,activity:string,target:number,start:string,end:string,owner:string,token:string,expires:number,members:Record<string,Member>}
const date=(v:string)=>/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v)
const short=(x:string)=>typeof x==='string'&&x.trim().length>0&&x.length<=60

export async function POST(req:NextRequest){
 const auth=await verifyStudentRequest(req)
 const uid=auth.identity?.uid
 if(!auth.authenticated||!uid||!auth.identity?.emailVerified)return reply(null,401)
 const parsed=await parseBoundedJsonBody<Record<string,string>>(req,650000)
 if(!parsed.ok||!parsed.data)return reply(null,400)
 const {action,id,token,name,alias,activity,start,end,day,member,data,version}=parsed.data
 const target=Number(parsed.data.target),minutes=Number(parsed.data.minutes)
 try{
 const db=getFirebaseAdminFirestore()!
 const self=db.collection('careerQuestPrivate').doc(hash(uid))
 const groups=db.collection('careerQuestSquads')
 const result=await db.runTransaction(async tx=>{
  const user=(await tx.get(self)).data()
  const ids:string[]=user?.ids||[]
  const revision=user?.version||'0'
  if(action==='load')return {version:revision,data:user?.data}
  if(action==='save'){
   if(version!==revision)return 409
   if(typeof data!=='string'||!data.startsWith('{')||!JSON.parse(data)?.days)return 400
   const next=key()
   tx.set(self,{data,version:next},{merge:true})
   return {version:next}
  }
  const identity=(gid:string)=>hash(gid+':'+uid)
  if(action==='list'){
   const list=[]
   for(const gid of ids){
    const g=(await tx.get(groups.doc(gid))).data() as Group|undefined
    const me=identity(gid)
    if(g?.members[me]){
     const {token:secret,...safe}=g
     list.push({...safe,id:gid,me,token:g.owner===me?secret:undefined})
    }
   }
   if(ids.length!==list.length)tx.set(self,{ids:list.map(g=>g.id)},{merge:true})
   return {list}
  }
  if(action==='create'){
   if(ids.length>=12||!short(alias)||!short(name)||!short(activity)||!date(start)||!date(end)||end<start||Date.parse(end)-Date.parse(start)>365*86400000||!Number.isInteger(target)||target<1||target>527040)return 400
   const gid=key(),owner=identity(gid)
   tx.create(groups.doc(gid),{name,activity,start,end,target,owner,token:key(),expires:Date.now()+604800000,members:{[owner]:{name:alias,days:{}}}})
   tx.set(self,{ids:[...ids,gid]},{merge:true})
   return {}
  }
  if(!/^[a-f0-9]{32}$/.test(id))return 400
  const ref=groups.doc(id),me=identity(id)
  const g=(await tx.get(ref)).data() as Group|undefined
  if(!g)return 403
  if(action==='join'){
   if(token!==g.token||Date.now()>g.expires||!short(alias)||ids.length>=12||Object.keys(g.members).length>=20)return 403
   if(!g.members[me]){
    g.members[me]={name:alias,days:{}}
    tx.set(self,{ids:[...ids,id]},{merge:true})
   }
  }else if(!g.members[me])return 403
  else if(action==='share'){
   if(!date(day)||day<g.start||day>g.end||Date.parse(day)>Date.now()+86400000||!Number.isInteger(minutes)||minutes<0||minutes>1440)return 400
   if(minutes)g.members[me].days[day]=minutes
   else delete g.members[me].days[day]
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
