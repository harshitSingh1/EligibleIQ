import {NextRequest} from 'next/server';
import {verifyStudentRequest} from '@/lib/backend/auth/student-request-auth';
import {getFirebaseAdminFirestore} from '@/lib/backend/firebase-admin';
import {parseBoundedJsonBody} from '@/lib/backend/core/api-utils';
import {EMPTY_STUDENT_PROFILE,type StudentProfile} from '@/lib/opportunities-data';
import {shortlist} from '@/lib/student-matches';
import {employerFeed} from '@/lib/ingestion/employer-feed-server';
import {loadPublishedOpportunityCatalogue} from '@/lib/catalogue/server';
import {createHash} from 'node:crypto';

export const maxDuration=60;
const available=()=>Boolean(process.env.BREVO_API_KEY&&process.env.BREVO_SENDER_EMAIL&&process.env.CRON_SECRET);
const fail=(status:number)=>Response.json({success:false},{status});
async function preferences(req:NextRequest){
  const {identity,authenticated}=await verifyStudentRequest(req);
  if(!authenticated||!identity?.emailVerified||!identity.email)return fail(401);
  const db=getFirebaseAdminFirestore();
  if(!db)return fail(503);
  const ref=db.collection('studentMail').doc(identity.uid);
  if(req.method==='PATCH'){
    const parsed=await parseBoundedJsonBody<Record<string,unknown>>(req,512);
    if(!parsed.ok)return fail(400);
    const {daily,weekly}=parsed.data;
    if(typeof daily!=='boolean'||typeof weekly!=='boolean')return fail(400);
    if(!daily&&!weekly)await ref.delete();
    else{
      const old=(await ref.get()).data();
      if(!available()&&((daily&&!old?.daily)||(weekly&&!old?.weekly)))return fail(503);
      await ref.set({daily,weekly,email:identity.email,changedAt:Date.now(),due:0},{merge:true});
    }
  }
  const data=(await ref.get()).data();
  const mine=data?.email===identity.email;
  return Response.json({success:true,data:{daily:mine&&!!data?.daily,weekly:mine&&!!data?.weekly,available:available()}},{headers:{'Cache-Control':'private, no-store'}});
}
export function PATCH(req:NextRequest){return preferences(req)}
export async function GET(req:NextRequest){
  if(!req.nextUrl.searchParams.has('run'))return preferences(req);
  if(!available()||req.headers.get('authorization')!=='Bearer '+process.env.CRON_SECRET)return fail(403);
  const db=getFirebaseAdminFirestore();
  if(!db)return fail(503);
  const now=Date.now(),today=new Date(now),day=today.toISOString().slice(0,10);
  const batch=await db.collection('studentMail').where('due','<=',now).orderBy('due').limit(100).get();
  if(batch.empty)return Response.json({sent:0});
  const jobs=await loadPublishedOpportunityCatalogue({strictVerifiedOnly:true,excludeExpired:true});
  let feed=await employerFeed();
  while(feed){
    jobs.push(...feed.rows.filter(o=>Date.parse(o.lastChecked)>now-172800000));
    if(!feed.nextPage)break;
    feed=await employerFeed(feed.nextPage,feed.generation);
  }
  let sent=0,failed=0;
  const queue=[...batch.docs];
  async function worker(){
    for(let doc=queue.shift();doc&&Date.now()-now<49000;doc=queue.shift()){
      try{
        const ref=doc.ref,v=doc.data();
        const weekly=v.weekly&&today.getUTCDay()===1;
        const due=Date.parse(day+'T00:00:00Z')+86400000;
        if(!weekly&&!v.daily){await ref.update({due});continue}
        const [a,b]=await db!.getAll(db!.doc('users/'+doc.id),db!.doc('studentPrivateState/'+doc.id));
        if(a.data()?.uid!==doc.id||a.data()?.email!==v.email||(b.exists&&b.data()?.uid!==doc.id)){await ref.update({due});continue}
        const p={...EMPTY_STUDENT_PROFILE,...a.data(),...b.data()} as StudentProfile;
        const known=new Set<string>(v.seen||[]);
        const seen=new Set<string>();
        const picks=shortlist(jobs,p,now).filter(({o,eligible})=>{
          const id=createHash('sha256').update(o.officialUrl).digest('hex').slice(0,24);
          if(!eligible||seen.has(id)||(!weekly&&known.has(id)))return false;
          seen.add(id);return true;
        }).slice(0,5);
        if(!picks.length){await ref.update({due});continue}
        const ok=await db!.runTransaction(async tx=>{
          const current=(await tx.get(ref)).data();
          if(!current||current.changedAt!==v.changedAt||current.lastAttempt===day)return false;
          tx.update(ref,{due,lastAttempt:day});return true;
        });
        if(!ok)continue;
        const textContent=['Here are openings that fit the Passport details we could check. Confirm the full criteria before applying.',
          ...picks.map(({o})=>o.title+' · '+o.organization+'\n'+o.officialUrl),
          'Manage alerts or unsubscribe: https://eligible-iq.vercel.app/settings'].join('\n\n');
        const response=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',signal:AbortSignal.timeout(5000),
          headers:{'api-key':process.env.BREVO_API_KEY!,'content-type':'application/json'},
          body:JSON.stringify({sender:{email:process.env.BREVO_SENDER_EMAIL,name:'EligibleIQ'},to:[{email:v.email}],subject:weekly?'Your Monday opportunity roundup':'New matches for your Passport',textContent})});
        if(!response.ok){failed++;continue}
        sent++;
        await ref.update({seen:[...known,...Array.from(seen).slice(0,5)].slice(-500)});
      }catch{failed++}
    }
  }
  await Promise.all(Array.from({length:5},worker));
  return Response.json({sent,failed},{status:failed?502:200});
}