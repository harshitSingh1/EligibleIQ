import { employerFeed } from '@/lib/ingestion/employer-feed-server';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;

// A scheduled read warms the same shared cache as dashboard reads.
// An empty deployment can populate itself even before the first scheduled run.
export async function GET() {
  try {
    const data=await employerFeed();
    return Response.json(data,{headers:{'Cache-Control':data.refreshing?'no-store':'public, max-age=0, s-maxage=300'}});
  } catch(error) {
    console.error('Employer feed unavailable',error instanceof Error?error.name:'unknown');
    return Response.json({rows:[],unavailable:true},{status:503,headers:{'Cache-Control':'no-store'}});
  }
}
