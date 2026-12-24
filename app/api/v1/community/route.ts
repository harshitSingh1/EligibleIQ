import {NextRequest, NextResponse} from 'next/server';
import {getFirebaseAdminFirestore} from '@/lib/backend/firebase-admin';
import {verifyStudentRequest} from '@/lib/backend/auth/student-request-auth';
import {requireServerAdminPermission} from '@/lib/backend';
import {checkRateLimit,parseBoundedJsonBody} from '@/lib/backend/core/api-utils';
import {approved, content, topics, type Entry} from '@/lib/community';

export const dynamic='force-dynamic';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(error:string,status:number)=>reply({error},status);

async function handle(req:NextRequest){
  try {
    const scope=req.nextUrl.searchParams.get('scope');
    const db=getFirebaseAdminFirestore();
    if(!db)return fail('Community storage is unavailable.',503);
    const inbox=db.collection('communityInbox');
    const feed=db.collection('communityPublic');
    if(req.method==='GET' && !scope){
      const rows=await feed.orderBy('publishedAt','desc').limit(100).get();
      return reply(rows.docs.map(d=>d.data()));
    }
    const auth=await verifyStudentRequest(req);
    if(!auth.authenticated || !auth.identity)return fail('Sign in again to continue.',401);
    const uid=auth.identity.uid;
    if(req.method==='GET' && scope==='mine'){
      const rows=await inbox.where('owner','==',uid).get();
      return reply(rows.docs.map(d=>{
        const {title,status,date}=d.data();
        return {title,status,date,id:d.id};
      }).sort((a,b)=>b.date-a.date));
    }
    if(req.method==='POST'){
      if(!checkRateLimit('share:'+uid,5,3600000).allowed)return fail('Please wait before sending more submissions.',429);
      const parsed=await parseBoundedJsonBody(req,16384);
      const data=parsed.ok?parsed.data:null;
      const text=data && content(data);
      if(!data || !text || typeof data.topic!=='string' || !topics.includes(data.topic) || typeof data.consent!=='boolean')
        return fail('Check the topic, title, story and publishing choice.',400);
      const ref=inbox.doc();
      await ref.create({...text,original:text.body,originalTitle:text.title,owner:uid,id:ref.id,version:1,
        topic:data.topic,consent:data.consent,status:'Pending',date:Date.now()});
      return reply({id:ref.id},201);
    }
    if(!requireServerAdminPermission(auth,'publish_opportunity').allowed)return fail('Publishing access required.',403);
    if(req.method==='GET'){
      const rows=await inbox.orderBy('date','desc').get();
      return reply(rows.docs.map(d=>{const entry=d.data();delete entry.owner;delete entry.reviewer;return entry;}));
    }
    const parsed=await parseBoundedJsonBody(req,16384);
    const data=parsed.ok?parsed.data:null;
    if(!data || typeof data.id!=='string'|| !/^[a-zA-Z0-9]{20}$/.test(data.id))return fail('Invalid submission.',400);
    const ref=inbox.doc(data.id);
    const result=await db.runTransaction(async tx=>{
      const row=await tx.get(ref);
      const current=row.data() as Entry|undefined;
      if(!current || current.version!==data.version)return false;
      const status=data.status;
      if(status!=='Reviewed' && status!=='Published' && status!=='Pending')return false;
      if(status==='Published' && current.consent!==true)return false;
      const text=content(data);
      if(!text)return false;
      const update={...text,status,reviewer:uid,updatedAt:Date.now(),version:current.version+1} as const;
      tx.update(ref,update);
      const post=approved({...current,...update});
      if(post)tx.set(feed.doc(ref.id),{...post,publishedAt:update.updatedAt});
      else tx.delete(feed.doc(ref.id));
      return true;
    });
    return result?reply({ok:true}):fail('Check consent and text, or reload to see the latest revision.',409);
  } catch {
    return fail('Could not reach community storage. Please retry.',503);
  }
}
export {handle as GET,handle as POST,handle as PATCH};
