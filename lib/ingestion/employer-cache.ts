import {excludedPosting} from '../catalogue/closed-postings';
import { gunzipSync, gzipSync } from 'node:zlib';
import {getOpportunityDeadlineEndMs, type OpportunityRecord} from '../opportunities-data';

export const feedCachePath='catalogueMaintenanceState/publicEmployerFeedV1';
export type FeedStore=Record<string,{checked:number;rows:OpportunityRecord[]}>;

export function decodeFeed(value:unknown):FeedStore {
  if(typeof value!=='string') return {};
  return JSON.parse(gunzipSync(Buffer.from(value,'base64'),{maxOutputLength:12*1024*1024}).toString('utf8'));
}

export function currentFeedRows(store:FeedStore,now:number) {
  return Object.values(store).filter(s=>now-s.checked<48*3600_000).flatMap(s=>s.rows)
    .filter(o=>!excludedPosting(o)&&(getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity)>now);
}

export interface SourceState {
  attempted:number; checked:number; failures:number;
  raw?:number; rejected?:number; duplicates?:number; kept?:number;
}
export type SourceMap=Record<string,SourceState>;
export interface FeedIndex {
  generation:string;
  ends:string[];
  sources:SourceMap;
}

export function dueAt(state?:SourceState) {
  if(!state) return 0;
  const hours=state.failures?Math.min(12,2**(state.failures-1)):6;
  return state.attempted+hours*3600_000;
}

export function pageFor(index:FeedIndex,id:string) {
  return index.ends.findIndex(last=>id<=last);
}

// Sort by stable listing ID so Tracker only needs one page for a save.
// Bound both uncompressed HTTP size and Firestore document size.
export function packFeed(store:FeedStore) {
  const entries=Object.entries(store).flatMap(([key,s])=>s.rows.map(row=>({key,row})));
  entries.sort((a,b)=>a.row.id<b.row.id?-1:a.row.id>b.row.id?1:0);
  const chunks:{last:string;payload:Buffer}[]=[];
  function pack(start:number,end:number) {
    if(start===end) return;
    const part:FeedStore={};
    for(let i=start;i<end;i++) {
      const {key,row}=entries[i];
      (part[key]??={checked:store[key].checked,rows:[]}).rows.push(row);
    }
    const json=JSON.stringify(part);
    const payload=Buffer.byteLength(json)<=2_500_000?gzipSync(json,{level:3}):null;
    if(payload && payload.length<=750_000) {
      chunks.push({last:entries[end-1].row.id,payload});
      return;
    }
    if(end-start===1) throw Error('Oversized listing');
    const mid=Math.floor((start+end)/2);
    pack(start,mid);
    pack(mid,end);
  }
  for(let i=0;i<entries.length;i+=800) pack(i,Math.min(i+800,entries.length));
  return chunks;
}

export function unpackPage(payload:unknown):FeedStore {
  if(!(payload instanceof Uint8Array)) throw Error('Missing feed page');
  return JSON.parse(gunzipSync(payload,{maxOutputLength:2_500_000}).toString('utf8'));
}

export function pagePath(index:FeedIndex,page:number) {
  return feedCachePath+'/pages/'+index.generation+'-'+page;
}

export async function listingForSave(
  data:{index?:FeedIndex;payload?:unknown;hidden?:string[]},id:string,now:number,
  read:(path:string)=>Promise<unknown>
) {
  if(data.hidden?.includes(id)) return undefined;
  const index=data.index;
  if(!index) return currentFeedRows(decodeFeed(data.payload),now).find(o=>o.id===id);
  const page=pageFor(index,id);
  if(page<0) return undefined;
  const store=unpackPage(await read(pagePath(index,page)));
  return currentFeedRows(store,now).find(o=>o.id===id);
}
