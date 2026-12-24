import { gunzipSync } from 'node:zlib';
import {getOpportunityDeadlineEndMs, type OpportunityRecord} from '../opportunities-data';

export const feedCachePath='catalogueMaintenanceState/publicEmployerFeedV1';
export type FeedStore=Record<string,{checked:number;rows:OpportunityRecord[]}>;

export function decodeFeed(value:unknown):FeedStore {
  if(typeof value!=='string') return {};
  return JSON.parse(gunzipSync(Buffer.from(value,'base64'),{maxOutputLength:12*1024*1024}).toString('utf8'));
}

export function currentFeedRows(store:FeedStore,now:number) {
  return Object.values(store).filter(s=>now-s.checked<48*3600_000).flatMap(s=>s.rows)
    .filter(o=>(getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity)>now);
}
