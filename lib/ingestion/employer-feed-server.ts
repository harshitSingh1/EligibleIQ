import {purgeExpiredJobs} from '../catalogue/job-maintenance';
import {pages,readPage} from './hiring-contact';
import {randomUUID} from 'node:crypto';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { boards, boardKey, endpoint, readBoard, type Board } from './employer-feed';
import {feedCachePath,decodeFeed,currentFeedRows,dueAt,packFeed,unpackPage,pagePath,
  type FeedStore,type FeedIndex,type SourceMap} from './employer-cache';
import { getOpportunityDeadlineEndMs } from '../opportunities-data';

import {careerPages,readCareers} from './public-careers';
const parserVersion=5;
const hour=3600_000;
const maxBytes=8*1024*1024;

// All request hosts and paths come from the checked-in registry. No request parameters,
// cookies, redirect targets or credentials are passed to upstream providers.
async function fetchBoard(b:Source,counts:{raw:number; rejected:number; duplicates:number}) {
  if('career' in b) return readCareers(b);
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
  return readBoard(b,JSON.parse(body+decoder.decode()),Date.now(),counts);
}



// Keep a bounded set of public employer boards available during read quota outages.
const emergencyBoards = new Set(['cloudsek','landor','phonepe','meesho','fampay','hevodata',
  'razorpaysoftwareprivatelimited','hackerrank','paytm','celonis','freshprints','arcesiumllc']);
let controls: {hidden?:string[], paused?:string[]} = {};
async function directListings() {
  const selected=boards.filter(b=>emergencyBoards.has(b.slug)&&!controls.paused?.includes(boardKey(b)));
  const contents=await Promise.allSettled(selected.map(b=>fetchBoard(b,{raw:0,rejected:0,duplicates:0})));
  const checked=Date.now();
  const rows=contents.flatMap(r=>r.status==='fulfilled'?r.value:[])
    .filter(o=>!controls.hidden?.includes(o.id)&&(getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity)>checked)
    .slice(0,100);
  return {rows,checked,partial:true,refreshing:false,nextPage:null};
}
let backup: ReturnType<typeof directListings> | undefined;
let retryAt=0;
export function directEmployerFeed(){
  if(!backup||Date.now()>=retryAt){
    retryAt=Date.now()+300_000;
    backup=directListings().catch(error=>{backup=undefined;throw error});
  }
  return backup;
}

const registry=[...boards,...careerPages,...pages];
type Source=typeof registry[number];
const keyOf=(b:Source)=>'url' in b?'direct-'+b.key:boardKey(b);
export const employerSources=registry.map(b=>({key:keyOf(b),name:'url' in b?b.organization:b.employer}));
const needsRefresh=(data:FirebaseFirestore.DocumentData,now:number)=>
  !(data.leaseUntil>now) && (data.parserVersion!==parserVersion ||
    data.boardCount!==registry.length || !(data.nextCheck>now));

// Never put upstream collection on the dashboard request path.
export async function employerFeed(page=0,generation='') {
  const db=getFirebaseAdminFirestore();
  if(!db) throw Error('No cache');
  return db.runTransaction(async tx=>{
    const data=(await tx.get(db.doc(feedCachePath))).data()??{};
    controls={hidden:data.hidden,paused:data.paused};
    backup=undefined;
    const index=data.index as FeedIndex|undefined;
    const now=Date.now();
    if(page && (!index || generation!==index.generation || page>=index.ends.length)) return null;
    const store=index
      ? index.ends.length?unpackPage((await tx.get(db.doc(pagePath(index,page)))).data()?.payload):{}
      : decodeFeed(data.payload);
    const warm=page===0 && needsRefresh(data,now);
    return {warm,rows:currentFeedRows(store,now).filter(o=>!data.hidden?.includes(o.id)),checked:data.checked||0,
      configured:registry.length,refreshed:data.refreshed||0,
      generation:index?.generation||'',nextPage:index && page+1<index.ends.length?page+1:null,
      refreshing:warm||data.leaseUntil>now};
  },{readOnly:true});
}

export async function refreshEmployerFeed() {
  const db=getFirebaseAdminFirestore();
  if(!db) throw Error('No cache');
  const doc=db.doc(feedCachePath);
  const start=Date.now(), generation=randomUUID();
  const previous=await db.runTransaction(async tx=>{
    const current=(await tx.get(doc)).data()??{};
    if(!needsRefresh(current,start)) return null;
    tx.set(doc,{leaseUntil:start+120000,owner:generation},{merge:true});
    return current;
  });
  if(!previous) return;
  const old=previous.index as FeedIndex|undefined;
  const store:FeedStore=old?{}:decodeFeed(previous.payload);
  if(old) {
    const snapshots=await Promise.all(old.ends.map((_,i)=>db.doc(pagePath(old,i)).get()));
    for(const snap of snapshots) {
      for(const [key,part] of Object.entries(unpackPage(snap.data()?.payload))) {
        if(store[key]) store[key].rows.push(...part.rows);
        else store[key]=part;
      }
    }
  }
  const sources:SourceMap={};
  for(const b of registry) {
    const key=keyOf(b);
    if(old?.sources[key]) sources[key]=old.sources[key];
  }
  const enabled=registry.filter(b=>!previous.paused?.includes(keyOf(b)));
  const queue=enabled.filter(b=>dueAt(sources[keyOf(b)])<=start)
    .sort((a,b)=>dueAt(sources[keyOf(a)])-dueAt(sources[keyOf(b)]));
  let refreshed=0;
  const failed:string[]=[];
  const groups=['greenhouse','lever','ashby','direct'].map(provider=>
    queue.filter(b=>('url' in b?'direct':b.provider)===provider));
  await Promise.all(groups.flatMap(group=>Array.from({length:2},async()=>{
    while(group.length && Date.now()-start<35000) {
      const b=group.shift()!, key=keyOf(b), attempted=Date.now();
      const counts={raw:0,rejected:0,duplicates:0};
      try {
        const rows=await fetchBoard(b,counts);
        if(!('url' in b) && store[key]?.rows.length && !counts.raw && !sources[key]?.failures)
          throw Error('Empty board needs a second observation');
        const checked=Date.now();
        store[key]={checked,rows};
        sources[key]={attempted,checked,failures:0,kept:rows.length,...('url' in b?{}:counts)};
        refreshed++;
      } catch {
        failed.push(key);
        const prior=sources[key];
        sources[key]={...prior,attempted,checked:store[key]?.checked||0,failures:(prior?.failures||0)+1};
      }
    }
  })));
  const checked=Date.now();
  const keys=new Set(registry.map(keyOf));
  for(const [key,s] of Object.entries(store)) {
    if(!keys.has(key)||checked-s.checked>=48*hour) delete store[key];
    else s.rows=s.rows.filter(o=>!previous.hidden?.includes(o.id)&&(getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity)>checked);
  }
  const active=Object.values(store).reduce((sum,s)=>sum+s.rows.length,0);
  const chunks=packFeed(store);
  const index:FeedIndex={generation,ends:chunks.map(c=>c.last),sources};
  // Stage immutable pages first. A failed refresh never replaces the last good snapshot.
  for(let i=0;i<chunks.length;i+=8) {
    const batch=db.batch();
    chunks.slice(i,i+8).forEach((chunk,j)=>batch.set(db.doc(pagePath(index,i+j)),{payload:chunk.payload,created:checked}));
    await batch.commit();
  }
  const nextCheck=Math.max(checked+60_000,Math.min(checked+24*hour,...enabled.map(b=>dueAt(sources[keyOf(b)]))));
  await db.runTransaction(async tx=>{
    const current=(await tx.get(doc)).data();
    if(current?.owner!==generation) throw Error('Refresh superseded');
    tx.set(doc,{paused:current?.paused??[],hidden:current?.hidden??[],index,active,parserVersion,boardCount:registry.length,checked,refreshed,failed,leaseUntil:0,nextCheck});
  });
  await purgeExpiredJobs(db,checked).catch(()=>console.error('Expired job cleanup interrupted'));
  console.info('Employer refresh',{refreshed,failed:failed.length,deferred:queue.length-refreshed-failed.length,
    active,pages:chunks.length});
  // Include abandoned writes from interrupted runs. Never delete the current generation.
  const stale=await doc.collection('pages').where('created','<',start).limit(300).select().get();
  if(stale.size) {
    const batch=db.batch();
    for(const page of stale.docs) batch.delete(page.ref);
    await batch.commit();
  }
}
