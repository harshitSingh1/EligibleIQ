'use client';
import {useState,useEffect,useRef} from 'react';
import type {SourceRegistryRecord} from '@/lib/ingestion/source-registry';
import type {DurableIngestionRunRecord} from '@/lib/ingestion/durable-firestore-store';

type Props={canManage:boolean;getToken:()=>Promise<string>};
export default function DurableSourceWorkspace({canManage,getToken}:Props){
 const tokenRef=useRef(getToken);
 useEffect(()=>{tokenRef.current=getToken;},[getToken]);
 const [sources,setSources]=useState<SourceRegistryRecord[]>([]);
 const [runs,setRuns]=useState<DurableIngestionRunRecord[]>([]);
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(true);
 const [query,setQuery]=useState('');
 const [state,setState]=useState('all');
 const [refresh,setRefresh]=useState(0);
 const [running,setRunning]=useState<string|null>(null);
 const [notice,setNotice]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  let alive=true;
  async function load(){
   setBusy(true);setError('');
   try{
    const token=await tokenRef.current();
    const headers={Authorization:'Bearer '+token};
    const responses=await Promise.all(['/api/v1/admin/sources?mode=durable','/api/v1/admin/ingestion?mode=durable'].map(url=>fetch(url,{headers,cache:'no-store',signal:controller.signal})));
    const [a,b]=await Promise.all(responses.map(r=>r.json()));
    if(!responses.every(r=>r.ok)||!a.success||!b.success||!Array.isArray(a.data?.sources)||!Array.isArray(b.data?.runs))throw Error('Authoritative source or ingestion storage unavailable.');
    if(alive){setSources(a.data.sources);setRuns(b.data.runs);}
   }catch{if(alive){setError('Unable to load authoritative records. No simulated data is shown.');setSources([]);setRuns([]);}}
   finally{if(alive)setBusy(false);}
  }
  void load();return()=>{alive=false;controller.abort();};
 },[refresh]);
 async function run(id:string){
  if(!canManage||running)return;
  setRunning(id);setNotice('');
  try{
   const token=await tokenRef.current();
   const response=await fetch('/api/v1/admin/ingestion',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'run_durable_ingestion_batch',sourceIds:[id],maxSourcesPerBatch:1})});
   const result=await response.json();
   if(!response.ok||!result.success||!result.data?.run)throw Error('Ingestion request failed or was unavailable.');
   const run=result.data.run as DurableIngestionRunRecord;
   setNotice('Recorded run: '+run.sourcesSucceeded+' succeeded, '+run.sourcesFailed+' failed, '+run.sourcesSkipped+' skipped. New records require moderation.');
   setRefresh(n=>n+1);
  }catch{setNotice('Unable to complete the ingestion request. Check server status before retrying.');}
  finally{setRunning(null);}
 }
 const visible=sources.filter(s=>(state==='all'||s.lifecycleState===state)&&[s.name,s.canonicalDomain,s.ingestionMethod].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 return <section className="space-y-5" aria-label="Authoritative source management"><header className="support-page-heading"><h1 className="font-display font-bold text-3xl">Source operations</h1><p className="text-sm text-[var(--sw-muted)]">Approved sources, recorded permission and real ingestion outcomes.</p></header>
 <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={busy||!!running} onClick={()=>setRefresh(n=>n+1)} className="support-surface rounded-xl px-4 py-3 font-semibold">Refresh records</button><span className="text-sm text-[var(--sw-muted)]">Authoritative Firestore registry · latest 200 sources and 50 runs</span></div>
 {notice&&<p role="status" className="support-soft-panel p-4">{notice}</p>}
 {busy?<p role="status">Loading authoritative records…</p>:error?<p role="alert" className="support-status-err p-4 rounded-xl">{error}</p>:<>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="grid gap-2">Search sources<input type="search" value={query} onChange={e=>setQuery(e.target.value)} className="support-surface rounded-xl p-3"/></label><label className="grid gap-2">Lifecycle<select value={state} onChange={e=>setState(e.target.value)} className="support-surface rounded-xl p-3"><option value="all">All states</option>{Array.from(new Set(sources.map(s=>s.lifecycleState))).map(s=><option key={s}>{s}</option>)}</select></label></div>
 {visible.length===0?<p role="status">No authoritative sources match this view.</p>:<div className="grid grid-cols-1 xl:grid-cols-2 gap-4">{visible.map(s=><article key={s.id} className="support-surface p-5 space-y-3 min-w-0 break-words"><div className="flex flex-wrap justify-between gap-2"><h2 className="font-display font-bold text-lg">{s.name}</h2><span>{s.lifecycleState}</span></div><p className="text-sm text-[var(--sw-muted)]">{s.canonicalDomain} · {s.ingestionMethod}</p><dl className="grid grid-cols-2 gap-3 text-sm">{[['Permission',s.permissionStatus],['Robots',s.robotsTxtStatus],['Health',s.healthStatus],['Freshness',s.freshnessStatus],['Polling',s.pollingIntervalMinutes+' min'],['Rate limit',s.rateLimitPerMinute+'/min'],['Last success',s.lastSuccessAt||'Never'],['Failures',String(s.consecutiveFailures)]].map(([k,v])=><div key={k}><dt className="text-[var(--sw-muted)]">{k}</dt><dd>{v}</dd></div>)}</dl>{s.lastErrorSummary&&<p className="text-sm">{s.lastErrorSummary}</p>}{canManage&&s.lifecycleState==='Active'&&<button type="button" disabled={!!running} onClick={()=>void run(s.id)} className="rounded-xl bg-[var(--sw-action)] text-white px-4 py-3 font-semibold">{running===s.id?'Running…':'Run approved ingestion'}</button>}</article>)}</div>}
 <h2 className="font-display font-bold text-xl">Recent ingestion runs</h2>{runs.length===0?<p>No recorded runs.</p>:<div className="space-y-2">{runs.map(r=><article key={r.id} className="support-surface p-4"><strong>{r.completedAt||r.startedAt}</strong><p className="text-sm">{r.sourcesSucceeded} succeeded · {r.sourcesFailed} failed · {r.sourcesSkipped} skipped · {r.totalStagedNew} new staged records</p></article>)}</div>}
 </>}
 </section>;
}
