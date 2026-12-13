'use client';
import {useEffect,useRef,useState} from 'react';
import type {DurableWorkerRunDocument,DurableWorkerDeadLetterDocument,DurableWorkerCheckpointDocument} from '@/lib/backend/workers/durable-worker-engine';
type Snapshot={runs:DurableWorkerRunDocument[];deadLetters:DurableWorkerDeadLetterDocument[];checkpoints:DurableWorkerCheckpointDocument[];supportedJobs:string[]};
export default function AdminWorkerMonitoring({getToken}:{getToken:()=>Promise<string>}){
 const tokenRef=useRef(getToken);
 useEffect(()=>{tokenRef.current=getToken;},[getToken]);
 const [data,setData]=useState<Snapshot|null>(null);
 const [error,setError]=useState('');
 const [refresh,setRefresh]=useState(0);
 const [job,setJob]=useState('all');
 useEffect(()=>{let alive=true;const controller=new AbortController();
 async function load(){try{const token=await tokenRef.current();const res=await fetch('/api/v1/admin/workers',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal});const payload=await res.json();if(!res.ok||!payload.success||!Array.isArray(payload.data?.runs)||!Array.isArray(payload.data?.deadLetters)||!Array.isArray(payload.data?.checkpoints)||!Array.isArray(payload.data?.supportedJobs))throw Error('Unavailable');if(alive){setData(payload.data);setError('');}}catch{if(alive){setData(null);setError('Authoritative worker records unavailable.');}}}
 void load();return()=>{alive=false;controller.abort();};},[refresh]);
 const runs=data?.runs.filter(r=>job==='all'||r.jobName===job)||[];
 const failures=data?.deadLetters.filter(r=>job==='all'||r.jobName===job)||[];
 return <section className="space-y-5"><header className="support-page-heading"><h1 className="font-display font-bold text-3xl">Worker monitoring</h1><p className="text-sm text-[var(--sw-muted)]">Recorded execution outcomes, retries and checkpoints. Latest 50 records per collection.</p></header><button type="button" onClick={()=>setRefresh(n=>n+1)} className="support-surface rounded-xl px-4 py-3">Refresh records</button>
 {error?<p role="alert">{error}</p>:!data?<p role="status">Loading worker records…</p>:<><label className="grid gap-2">Worker job<select value={job} onChange={e=>setJob(e.target.value)} className="support-surface rounded-xl p-3"><option value="all">All jobs</option>{data.supportedJobs.map(j=><option key={j} value={j}>{j}</option>)}</select></label>
 <h2 className="font-display font-bold text-xl">Execution history</h2>{runs.length===0?<p>No recorded runs for this view.</p>:runs.map(r=><article key={r.id} className="support-surface p-5 space-y-2 break-words"><h3 className="font-bold">{r.jobName} · {r.status}</h3><p>{r.windowKey} · Attempt {r.attemptCount}</p><p>{r.processedCount} processed · {r.succeededCount} succeeded · {r.failedCount} failed · {r.skippedDuplicateCount} duplicate executions skipped</p><p>{r.deadLetteredCount} dead-lettered · {r.hasMoreItems?'More items remain':'No remaining items recorded'}</p>{r.lastErrorMessage&&<p>{r.lastErrorMessage}</p>}{r.retryEligible&&<p>Retry eligible{r.nextRetryAtMs?': '+new Date(r.nextRetryAtMs).toISOString():''}</p>}</article>)}
 <h2 className="font-display font-bold text-xl">Dead letters</h2>{failures.length===0?<p>No recorded dead letters in this view.</p>:failures.map(f=><article key={f.deadLetterId} className="support-surface p-4 break-words"><strong>{f.jobName} · {f.failureCategory}</strong><p>{f.errorReason}</p><p>{f.attemptsExhausted} attempts · {f.recordedAtIso}</p></article>)}
 <h2 className="font-display font-bold text-xl">Checkpoints</h2>{data.checkpoints.filter(c=>job==='all'||c.jobName===job).map(c=><article key={c.jobName} className="support-surface p-4 break-words"><strong>{c.jobName}</strong><p>{c.updatedAtIso} · {c.hasMoreItems?'Continuation pending':'No continuation recorded'}</p></article>)}</>}
 </section>;
}
