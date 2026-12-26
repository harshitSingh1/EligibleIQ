import {expect,test} from 'bun:test';
import {expiredJob,removeJob} from '../job-maintenance';
import {listingForSave} from '../../ingestion/employer-cache';

const now=Date.parse('2026-12-26T10:00:00Z');
const job={category:'Jobs',status:'published',deadline:'2026-12-24'};
test('cleanup protects live, undated, unpublished and recurring records',()=>{
  expect(expiredJob(job,now)).toBe(true);
  for(const change of [{deadline:'Unspecified'},{deadline:'2026-12-27'},{status:'draft'},
    {category:'Scholarships'},{status:'pending_review'},{deadlineExactAt:'2026-12-26T11:00:00Z'}])
    expect(expiredJob({...job,...change},now)).toBe(false);
});
test('deleted imports cannot be saved from a stale snapshot',async()=>{
  expect(await listingForSave({hidden:['feed-test'],payload:'invalid'},'feed-test',now,async()=>undefined)).toBeUndefined();
});
test('cleanup rechecks deadlines and writes both deletes and audit together',async()=>{
  const writes:string[]=[];
  let row=job;
  const tx={get:async()=>({data:()=>row}),delete:(path:string)=>writes.push(path),create:(path:string)=>writes.push(path)};
  const db={collection:(name:string)=>({doc:(id='event')=>name+'/'+id}),runTransaction:(f:(t:typeof tx)=>unknown)=>f(tx)} as unknown as FirebaseFirestore.Firestore;
  row={...job,deadline:'2027-01-01'};
  expect(await removeJob(db,'job',null,now)).toBe(false);
  expect(writes).toEqual([]);
  row=job;
  expect(await removeJob(db,'job',null,now)).toBe(true);
  expect(writes).toEqual(['opportunities/job','publicOpportunities/job','adminAuditLogs/event']);
});
