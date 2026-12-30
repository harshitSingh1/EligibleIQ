import {after} from 'next/server';
import { directEmployerFeed,employerFeed,refreshEmployerFeed } from '@/lib/ingestion/employer-feed-server';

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
    return Response.json(data,{headers:{'Cache-Control':data.refreshing||params.has('audit')?'no-store':'public, max-age=30, s-maxage=600, stale-while-revalidate=900'}});
  } catch(error) {
    const params=new URL(request.url).searchParams;
    const code=(error as {code?:unknown})?.code;
    if((code===8||code==='resource-exhausted'||code===14||code===4)&&!params.has('audit')){
      if(Number(params.get('page'))) return new Response(null,{status:409});
      const data=await directEmployerFeed().catch(()=>null);
      if(data?.rows.length) return Response.json(data,{headers:{'Cache-Control':'public, max-age=0, s-maxage=240'}});
    }
    console.warn('Employer feed unavailable',code);
    return Response.json({rows:[],unavailable:true},{status:503,headers:{'Cache-Control':'no-store'}});
  }
}
