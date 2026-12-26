'use client';
import {useState} from 'react';
type Source={key:string,name:string,paused:boolean,checked:number};

export default function AdminEmployerSources({getToken}:{getToken:()=>Promise<string>}){
  const [rows,setRows]=useState<Source[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const [search,setSearch]=useState('');
  async function load(row?:Source){
    setBusy(true);
    setError(false);
    try{
      const query=row?'?key='+encodeURIComponent(row.key)+'&pause='+!row.paused:'';
      const res=await fetch('/api/v1/admin/employer-sources'+query,{
        method:row?'PATCH':'GET',headers:{Authorization:'Bearer '+await getToken()}
      });
      if(!res.ok) throw Error();
      setRows(await res.json());
    }catch{setError(true)}
    finally{setBusy(false)}
  }
  return <details className="support-surface p-5" onToggle={e=>{
    if(e.currentTarget.open&&!busy) void load();
  }}>
    <summary className="cursor-pointer font-bold">Automatic employer feeds {rows.length>0&&'· '+rows.filter(r=>r.paused).length+' paused'}</summary>
    <p className="my-3 text-sm">Pausing stops future scans. Existing listings age out within 48 hours of the last successful check.</p>
    <input type="search" placeholder="Find an employer" aria-label="Find an employer" value={search}
      onChange={e=>setSearch(e.target.value)} className="w-full p-3 rounded-xl bg-transparent border border-[var(--sw-border)]"/>
    {error&&<button onClick={()=>load()}>Could not sync feeds. Retry</button>}
    {busy&&<p role="status">Syncing feeds…</p>}
    <div className="max-h-80 overflow-auto">
    {rows.filter(r=>(r.name+' '+r.key).toLowerCase().includes(search.toLowerCase())).map(r=>
      <div key={r.key} className="flex items-center justify-between py-3 gap-3 text-sm border-b border-[var(--sw-border)]">
        <div><strong>{r.name}</strong><p className="break-all text-xs">{r.key} · {r.checked?new Date(r.checked).toLocaleString():'Awaiting scan'}</p></div>
        <button disabled={busy} onClick={()=>load(r)} className="rounded-xl px-3 py-2 bg-[var(--sw-soft)] font-semibold hover:shadow-md">{r.paused?'Resume':'Pause'}</button>
      </div>)}
    </div>
  </details>;
}
