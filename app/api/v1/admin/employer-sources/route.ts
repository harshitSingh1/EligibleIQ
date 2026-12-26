import {verifyRequestAuthToken} from '@/lib/backend/auth/request-auth';
import {requireServerAdminPermission} from '@/lib/backend/auth/auth-service';
import {getFirebaseAdminFirestore} from '@/lib/backend/firebase-admin';
import {employerSources} from '@/lib/ingestion/employer-feed-server';
import {feedCachePath} from '@/lib/ingestion/employer-cache';

async function handle(req:Request){
  const auth=await verifyRequestAuthToken(req.headers.get('authorization'));
  const access=requireServerAdminPermission(auth,'manage_sources');
  if(!access.allowed) return new Response(null,{status:auth.authenticated?403:401});
  const db=getFirebaseAdminFirestore();
  if(!db) return new Response(null,{status:503});
  const ref=db.doc(feedCachePath);
  if(req.method==='PATCH'){
    const params=new URL(req.url).searchParams;
    const key=params.get('key');
    const pause=params.get('pause');
    const source=employerSources.find(s=>s.key===key);
    if(!source || (pause!=='true'&&pause!=='false')) return new Response(null,{status:400});
    await db.runTransaction(async tx=>{
      const paused=new Set<string>((await tx.get(ref)).data()?.paused??[]);
      if(paused.has(source.key)===(pause==='true')) return;
      if(pause==='true') paused.add(source.key);
      else paused.delete(source.key);
      tx.set(ref,{paused:[...paused],nextCheck:0},{merge:true});
      const log=db.collection('adminAuditLogs').doc();
      tx.create(log,{id:log.id,actorUid:access.identity.uid,actorEmail:access.identity.email??'',
        actorRole:access.identity.adminRole,action:'source_updated',targetEntityType:'source',
        targetEntityId:source.key,targetLabel:source.name,previousState:pause==='true'?'enabled':'paused',
        newState:pause==='true'?'paused':'enabled',timestamp:new Date().toISOString()});
    });
  }
  const data=(await ref.get()).data();
  return Response.json(employerSources.map(s=>({...s,paused:!!data?.paused?.includes(s.key),
    checked:data?.index?.sources?.[s.key]?.checked||0})),{headers:{'Cache-Control':'private, no-store'}});
}
export {handle as GET,handle as PATCH};
