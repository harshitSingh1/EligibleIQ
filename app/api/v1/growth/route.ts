import {NextRequest} from 'next/server';
import {FieldValue} from 'firebase-admin/firestore';
import {getFirebaseAdminFirestore} from '@/lib/backend/firebase-admin';
import {checkRateLimit,parseBoundedJsonBody} from '@/lib/backend/core/api-utils';
const allowed=/^(guest|assessed|preview|complete|saved|tracked|(start|return)_(matches|save|tracker|notifications|apply|community|eligible))$/;
export async function POST(req:NextRequest){
  if(req.headers.get('origin')!==req.nextUrl.origin||req.headers.get('sec-fetch-site')!=='same-origin')return new Response(null,{status:403});
  if(!checkRateLimit('journey:'+req.headers.get('x-forwarded-for'),30,60000).allowed)return new Response(null,{status:429});
  const body=await parseBoundedJsonBody<Record<string,unknown>>(req,512);
  if(!body.ok)return new Response(null,{status:400});
  const {event,device}=body.data;
  if(typeof event!=='string'||!allowed.test(event)||(device!=='mobile'&&device!=='desktop'))return new Response(null,{status:400});
  const db=getFirebaseAdminFirestore();
  if(!db)return new Response(null,{status:503});
  const day=new Date().toISOString().slice(0,10);
  await db.doc('journeyDays/'+day).set({[event]:FieldValue.increment(1),...(event==='guest'?{[device]:FieldValue.increment(1)}:{})},{merge:true});
  return new Response(null,{status:204});
}