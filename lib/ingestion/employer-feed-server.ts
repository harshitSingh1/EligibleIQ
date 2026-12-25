import {pages,readPage} from './hiring-contact';
import { gzipSync } from 'node:zlib';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { boards, boardKey, endpoint, readBoard, type Board } from './employer-feed';
import {feedCachePath,decodeFeed,currentFeedRows} from './employer-cache';
import { getOpportunityDeadlineEndMs } from '../opportunities-data';

const parserVersion=3;
const hour=3600_000;
const maxBytes=8*1024*1024;

// All request hosts and paths come from the checked-in registry. No request parameters,
// cookies, redirect targets or credentials are passed to upstream providers.
async function fetchBoard(b:Board | typeof pages[number]) {
  const page='url' in b;
  const response=await fetch(page?b.url:endpoint(b),{
    cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6500),
    headers:{Accept:page?'text/html':'application/json','User-Agent':'EligibleIQ/1.0 (+https://eligible-iq.vercel.app/organizations)'}
  });
  if(!response.ok || !response.body || !response.headers.get('content-type')?.includes(page?'text/html':'json')) {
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
  if(page)return readPage(b,body+decoder.decode(),Date.now());
  return readBoard(b,JSON.parse(body+decoder.decode()),Date.now());
}


export async function employerFeed() {
  const db=getFirebaseAdminFirestore();
  if(!db) throw Error('No cache');
  const doc=db.doc(feedCachePath);
  const start=Date.now();
  const state=await db.runTransaction(async tx=>{
    const current=(await tx.get(doc)).data() || {};
    const refresh=!((current.parserVersion===parserVersion && current.boardCount===boards.length && current.nextCheck>start) || current.leaseUntil>start);
    if(refresh) tx.set(doc,{leaseUntil:start+120000},{merge:true});
    return {current,refresh};
  });
  const store=decodeFeed(state.current.payload);
  let checked=Number(state.current.checked)||0;
  let refreshed=Number(state.current.refreshed)||0;
  if(state.refresh) {
    refreshed=0;
    // New and least-recently checked boards get the next time slot first.
    const queue=boards.slice().sort((a,b)=>(state.current.attempted?.[boardKey(a)]??0)-(state.current.attempted?.[boardKey(b)]??0));
    const attempted:Record<string,number>={...state.current.attempted};
    // Interleave providers so one slow board never blocks a whole provider.
    const groups=['greenhouse','lever','ashby'].map(provider=>queue.filter(b=>b.provider===provider));
    const failed:string[]=[];
    const direct=Promise.all(pages.map(async page=>{
      const key="direct-"+page.key;
      try {store[key]={rows:await fetchBoard(page),checked:Date.now()};refreshed++}
      catch {failed.push(key);delete store[key]}
    }));
    await Promise.all(groups.flatMap(group=>Array.from({length:2},async()=>{
      while(group.length && Date.now()-start<46000) {
        const b=group.shift()!;
        attempted[boardKey(b)]=Date.now();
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
    await direct;
    checked=Date.now();
    const keys=new Set([...boards.map(boardKey),...pages.map(p=>"direct-"+p.key)]);
    for(const [key,s] of Object.entries(store)) {
      if(!keys.has(key) || checked-s.checked>=48*hour) delete store[key];
      else s.rows=s.rows.filter(o=>(getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity)>checked);
    }
    let payload=gzipSync(JSON.stringify(store)).toString('base64');
    if(payload.length>920000){
      for(const board of Object.values(store)) for(const row of board.rows) delete row.noticeExcerpt;
      payload=gzipSync(JSON.stringify(store)).toString('base64');
    }
    if(payload.length>960000) throw Error('Cache exceeds document limit');
    await doc.set({parserVersion,payload,attempted,boardCount:boards.length,checked,refreshed,failed,leaseUntil:0,nextCheck:checked+(refreshed?18:1)*hour});
  }
  const now=Date.now();
  const rows=currentFeedRows(store,now);
  return {rows,checked,refreshed,configured:boards.length+pages.length,refreshing:!state.refresh && state.current.leaseUntil>start};
}
