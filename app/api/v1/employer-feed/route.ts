import {after} from 'next/server';
import { employerFeed,refreshEmployerFeed } from '@/lib/ingestion/employer-feed-server';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;

// A scheduled read warms the same shared cache as dashboard reads.
// An empty deployment can populate itself even before the first scheduled run.
export async function GET(request:Request) {
  try {
    const params=new URL(request.url).searchParams;
    const page=Number(params.get('page')||0);
    if(!Number.isSafeInteger(page)||page<0) return new Response(null,{status:400});
    const result=await employerFeed(page,params.get('generation')||'');
    if(!result) return new Response(null,{status:409,headers:{'Cache-Control':'no-store'}});
    const {warm,...data}=result;
    if(warm) after(async()=>{try{await refreshEmployerFeed()}catch{console.error('Employer refresh interrupted')}});
    return Response.json(data,{headers:{'Cache-Control':data.refreshing?'no-store':'public, max-age=0, s-maxage=60'}});
  } catch(error) {
    console.error('Employer feed unavailable',error instanceof Error?error.name:'unknown');
    return Response.json({rows:[],unavailable:true},{status:503,headers:{'Cache-Control':'no-store'}});
  }
}
