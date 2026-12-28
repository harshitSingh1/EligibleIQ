'use client';
import AdminStudentInsights from './AdminStudentInsights';
import {useState} from 'react';
import type {ProfileRow} from '@/lib/database/types/database-types';

type Account=Pick<ProfileRow,'firebase_uid'|'email'|'email_verified'|'display_name'|'primary_role'|'account_status'|'created_at'|'last_seen_at'>;

export default function AdminAccountDirectory({getToken}:{getToken:()=>Promise<string>}) {
  const [query,setQuery]=useState('');
  const [result,setResult]=useState<{data:Account[],count:number,page:number,q:string}>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  async function read(page:number,q:string){
    setBusy(true);
    setError(false);
    try {
      const params=new URLSearchParams({directory:'profiles',page:String(page),q});
      const res=await fetch('/api/v1/admin/users?'+params,{cache:'no-store',headers:{Authorization:'Bearer '+await getToken()}});
      if(!res.ok) throw Error();
      setResult({...await res.json(),page,q});
    }catch{setError(true);setResult(undefined)}
    finally{setBusy(false)}
  }
  return <details className="support-surface p-5" onToggle={e=>{
    if(e.currentTarget.open&&!result&&!busy) void read(0,'');
  }}>
    <summary className="font-bold cursor-pointer">Registered profiles {result&&'· '+result.count}</summary>
    <form className="flex gap-2 py-4" onSubmit={e=>{e.preventDefault();void read(0,query)}}>
      <input type="search" aria-label="Exact email or account ID" placeholder="Exact email or account ID"
        className="flex-1 min-w-0 bg-transparent rounded-xl border border-[var(--sw-border)] p-2" value={query} onChange={e=>setQuery(e.target.value)}/>
      <button disabled={busy} className="rounded-xl px-4 bg-indigo-700 text-white">Search</button>
    </form>
    {busy?<p role="status">Loading accounts…</p>:error?<p role="alert">Profiles unavailable. Search again to retry.</p>:result&&<>
      {!result.count&&<p>No matching profiles.</p>}
      {result.data.map(a=><details className="border-b border-[var(--sw-border)] py-3 text-sm break-words" key={a.firebase_uid}>
        <summary className="cursor-pointer"><strong>{a.display_name}</strong> · {a.email} · {a.account_status}</summary>
        <div className="pt-2">{a.primary_role} · {a.email_verified?'Email verified':'Unverified'} · ID {a.firebase_uid}</div>
        <p>Joined {new Date(a.created_at).toLocaleDateString()} · Last seen {a.last_seen_at?new Date(a.last_seen_at).toLocaleString():'Unknown'}</p>
        <AdminStudentInsights uid={a.firebase_uid} getToken={getToken}/>
      </details>)}
      <div className="flex justify-between mt-3 text-sm font-bold">
        <button disabled={!result.page} className="disabled:opacity-40" onClick={()=>read(result.page-1,result.q)}>Previous</button>
        <button disabled={(result.page+1)*20>=result.count} className="disabled:opacity-40" onClick={()=>read(result.page+1,result.q)}>Next</button>
      </div>
    </>}
  </details>;
}
