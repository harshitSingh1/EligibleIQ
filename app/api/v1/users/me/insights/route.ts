import type {NextRequest} from 'next/server';
import {verifyStudentRequest} from '@/lib/backend/auth/student-request-auth';
import {verifyRequestAuthToken} from '@/lib/backend/auth/request-auth';
import {getFirebaseAdminFirestore,requireServerAdminPermission,parseBoundedJsonBody} from '@/lib/backend';
import {visitorPage} from '@/lib/analytics/visitor-pages';
import {sharedPassport} from '@/lib/backend/services/student-persistence';

const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const valid=(id:string)=>/^[A-Za-z0-9_:-]{1,128}$/.test(id);
const day=()=>Math.floor(Date.now()/86400000);
type Totals=Record<string,Record<string,number>>;
function recent(days:Totals={},now=day()){
 return Object.fromEntries(Object.entries(days).filter(([d])=>+d>now-30&&+d<=now));
}
function allowed(page:string){
 return page.startsWith('/') && (visitorPage('/',page.slice(1))===page || visitorPage(page,null)===page);
}

export async function GET(req:NextRequest){
 const auth=await verifyStudentRequest(req);
 const uid=auth.identity?.uid;
 if(!auth.authenticated||!uid||!valid(uid))return reply(null,401);
 try{
  const data=(await getFirebaseAdminFirestore()!.collection('studentPrivateState').doc(uid).get()).data();
  if(data&&data.uid!==uid)return reply(null,403);
  return reply({passport:data?.insights?.passport===true,time:data?.insights?.time===true});
 }catch{return reply(null,503)}
}

export async function POST(req:NextRequest){
 const auth=await verifyStudentRequest(req);
 const uid=auth.identity?.uid;
 if(!auth.authenticated||!uid||!valid(uid)||!auth.identity?.emailVerified)return reply(null,401);
 const body=await parseBoundedJsonBody<Record<string,unknown>>(req,1024);
 if(!body.ok||!body.data)return reply(null,400);
 const {key,value,page,seconds}=body.data;
 const preference=(key==='passport'||key==='time')&&typeof value==='boolean';
 if(!preference && !(typeof page==='string'&&allowed(page)&&typeof seconds==='number'&&Number.isInteger(seconds)&&seconds>0&&seconds<=65))return reply(null,400);
 try{
  const db=getFirebaseAdminFirestore()!;
  const ref=db.collection('studentPrivateState').doc(uid);
  const status=await db.runTransaction(async tx=>{
   const data=(await tx.get(ref)).data();
   if(data&&data.uid!==uid)return 403;
   const insights=data?.insights??{};
   const now=day();
   const days=recent(insights.days,now);
   if(preference){
    insights[key]=value;
    insights[key+'ChangedAt']=new Date().toISOString();
   }else{
    if(insights.time!==true)return 403;
    const row=days[now]??={};
    const label=String(page);
    row[label]=Math.min(86400,(row[label]||0)+Number(seconds));
   }
   insights.days=insights.time===true?days:{};
   tx.set(ref,{uid,insights},{mergeFields:['uid','insights']});
   return 200;
  });
  return reply(null,status);
 }catch{return reply(null,503)}
}

// Keep the target ID out of URLs and require the directory permission and an elevated role.
export async function PUT(req:NextRequest){
 const auth=await verifyRequestAuthToken(req.headers.get('authorization'));
 const check=requireServerAdminPermission(auth,'view_users_and_roles');
 if(!check.allowed)return reply(null,403);
 const actor=check.identity;
 if(actor.adminRole!=='super_admin'&&actor.adminRole!=='admin')return reply(null,403);
 const body=await parseBoundedJsonBody<{uid:string}>(req,512);
 if(!body.ok||typeof body.data?.uid!=='string'||!valid(body.data.uid))return reply(null,400);
 const {uid}=body.data;
 try{
  const db=getFirebaseAdminFirestore()!;
  const ref=db.collection('studentPrivateState').doc(uid);
  const audit=db.collection('adminAuditLogs').doc();
  const result=await db.runTransaction(async tx=>{
   const extra=(await tx.get(ref)).data();
   if(extra&&extra.uid!==uid)throw Error();
   const sharing=extra?.insights;
   let passport=null;
   if(sharing?.passport===true){
    const core=(await tx.get(db.collection('users').doc(uid))).data()??{};
    if(core.uid!==undefined&&core.uid!==uid)throw Error();
    passport=sharedPassport(core,extra??{});
   }
   const totals:Record<string,number>={};
   if(sharing?.time===true){
    const days=recent(sharing.days);
    for(const row of Object.values(days))for(const [page,s] of Object.entries(row)){
     if(allowed(page)&&Number.isSafeInteger(s)&&s>0)totals[page]=(totals[page]||0)+s;
    }
    if(Object.keys(days).length!==Object.keys(sharing.days??{}).length)tx.update(ref,{'insights.days':days});
   }
   tx.create(audit,{id:audit.id,timestamp:new Date().toISOString(),actorUid:actor.uid,actorEmail:actor.email||actor.uid,actorRole:actor.adminRole,action:'student_insights_viewed',targetEntityType:'user',targetEntityId:uid,targetLabel:uid,reason:'Review shared Passport and engagement'});
   return {passport,activity:sharing?.time===true?totals:null};
  });
  return reply(result);
 }catch{return reply(null,503)}
}
