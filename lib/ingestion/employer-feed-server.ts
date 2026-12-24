import { gzipSync, gunzipSync } from 'node:zlib';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { boards, boardKey, endpoint, readBoard, type Board } from './employer-feed';
import type { OpportunityRecord } from '../opportunities-data';
import { getOpportunityDeadlineEndMs } from '../opportunities-data';

const hour=3600_000;
type Snapshot = { checked:number; rows:OpportunityRecord[] };
type Store = Record<string,Snapshot>;
const maxBytes=8*1024*1024;

// All request hosts and paths come from the checked-in registry. No request parameters,
// cookies, redirect targets or credentials are passed to upstream providers.
async function fetchBoard(b:Board) {
  const response=await fetch(endpoint(b),{
    cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6500),
    headers:{Accept:'application/json','User-Agent':'EligibleIQ/1.0 (+https://eligible-iq.vercel.app/organizations)'}
  });
  if(!response.ok || !response.body || !response.headers.get('content-type')?.includes('json')) {
    await response.body?.cancel();
    throw Error('HTTP '+response.status);
  }
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let bytes=0, body='';
  for (;;) {
    const {done,value}=await reader.read();
    if(done) break;
    bytes+=value.byteLength;
    if(bytes>maxBytes) {await reader.cancel(); throw Error('Board exceeds limit');}
    body+=decoder.decode(value,{stream:true});
  }
  return readBoard(b,JSON.parse(body+decoder.decode()),Date.now());
}

function decode(value:unknown):Store {
  if(typeof value!=='string') return {};
  return JSON.parse(gunzipSync(Buffer.from(value,'base64'),{maxOutputLength:12*1024*1024}).toString('utf8'));
}

export async function employerFeed() {
  const db=getFirebaseAdminFirestore();
  if(!db) throw Error('No cache');
  const doc=db.collection('catalogueMaintenanceState').doc('publicEmployerFeedV1');
  const start=Date.now();
  const state=await db.runTransaction(async tx=>{
    const current=(await tx.get(doc)).data() || {};
    const refresh=!(current.nextCheck>start || current.leaseUntil>start);
    if(refresh) tx.set(doc,{leaseUntil:start+120000},{merge:true});
    return {current,refresh};
  });
  const store=decode(state.current.payload);
  let checked=Number(state.current.checked)||0;
  let refreshed=Number(state.current.refreshed)||0;
  if(state.refresh) {
    refreshed=0;
    const queue=boards.slice();
    // Interleave providers so one slow board never blocks a whole provider.
    const groups=['greenhouse','lever','ashby'].map(provider=>queue.filter(b=>b.provider===provider));
    const failed:string[]=[];
    await Promise.all(groups.flatMap(group=>Array.from({length:2},async()=>{
      while(group.length && Date.now()-start<46000) {
        const b=group.shift()!;
        try {
          const rows=await fetchBoard(b);
          store[boardKey(b)]={checked:Date.now(),rows};
          refreshed++;
        } catch(error) {
          failed.push(boardKey(b));
          console.warn('Employer feed',boardKey(b),error instanceof Error?error.message.slice(0,80):'error');
        }
      }
    })));
    checked=Date.now();
    const keys=new Set(boards.map(boardKey));
    for(const [key,s] of Object.entries(store)) {
      if(!keys.has(key) || checked-s.checked>=48*hour) delete store[key];
      else s.rows=s.rows.filter(o=>(getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity)>checked);
    }
    const payload=gzipSync(JSON.stringify(store)).toString('base64');
    if(payload.length>960000) throw Error('Cache exceeds document limit');
    await doc.set({payload,checked,refreshed,failed,leaseUntil:0,nextCheck:checked+(refreshed?18:1)*hour});
  }
  const now=Date.now();
  const rows=Object.values(store).filter(s=>now-s.checked<48*hour).flatMap(s=>s.rows)
    .filter(o=>(getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity)>now);
  return {rows,checked,refreshed,configured:boards.length,refreshing:!state.refresh && state.current.leaseUntil>start};
}
