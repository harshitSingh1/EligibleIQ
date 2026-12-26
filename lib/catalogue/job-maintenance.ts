import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { feedCachePath, listingForSave } from '../ingestion/employer-cache';
import { getOpportunityDeadlineEndMs } from '../opportunities-data';

export function suppressImport(db:Firestore,tx:Transaction,id:string) {
  if(id.startsWith('feed-')) tx.set(db.doc(feedCachePath),{hidden:FieldValue.arrayUnion(id)},{merge:true});
}

export function expiredJob(data:FirebaseFirestore.DocumentData,now:number) {
  if(data.isDemoData || !['published','expired'].includes(data.status) ||
     !['Jobs','Internships','Apprenticeships'].includes(data.category)) return false;
  return (getOpportunityDeadlineEndMs(data.deadline,data.deadlineExactAt)??Infinity)<=now;
}

type Actor={uid:string,email?:string|null,adminRole:string};
export async function removeJob(db:Firestore,id:string,actor:Actor|null,now=Date.now()) {
  return db.runTransaction(async tx=>{
    const ref=db.collection('opportunities').doc(id);
    const data=(await tx.get(ref)).data();
    if(!actor && (!data || !expiredJob(data,now))) return false;
    const row=data ?? (id.startsWith('feed-') ? await listingForSave(
      (await tx.get(db.doc(feedCachePath))).data()??{},id,now,
      async path=>(await tx.get(db.doc(path))).data()?.payload
    ):null);
    if(!row) return false;
    suppressImport(db,tx,id);
    tx.delete(ref);
    tx.delete(db.collection('publicOpportunities').doc(id));
    const log=db.collection('adminAuditLogs').doc();
    tx.create(log,{id:log.id,actorUid:actor?.uid??'scheduler',actorEmail:actor?.email??'',
      actorRole:actor?.adminRole??'system',action:'opportunity_deleted',targetEntityType:'opportunity',
      targetEntityId:id,targetLabel:String(row.title??id),previousState:row.status??'published',
      newState:'deleted',reason:actor?'Admin removal':'Deadline passed',timestamp:new Date(now).toISOString()});
    return true;
  });
}

// Each refresh already holds the shared feed lease. Re-read candidates inside their delete transaction.
export async function purgeExpiredJobs(db:Firestore,now:number) {
  const rows=await db.collection('opportunities').where('status','in',['published','expired'])
    .select('status','category','isDemoData','deadline','deadlineExactAt').get();
  const due=rows.docs.filter(d=>expiredJob(d.data(),now)).slice(0,100);
  for(let i=0;i<due.length;i+=8) await Promise.all(due.slice(i,i+8).map(d=>removeJob(db,d.id,null,now)));
}
