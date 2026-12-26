'use client';

import {useState} from 'react';
import {Briefcase, Pencil, Trash2} from 'lucide-react';
import {INITIAL_ADMIN_CATEGORIES} from '@/lib/admin/admin-engine';
import type {OpportunityRecord} from '@/lib/opportunities-data';
import {useEmployerFeed} from './EmployerFeed';

type Props={
  categories:boolean;
  managed:OpportunityRecord[];
  edit?:(row:OpportunityRecord)=>void;
  remove?:(row:OpportunityRecord)=>Promise<boolean>;
};

export default function AdminJobLibrary({categories,managed,edit,remove}:Props) {
  const {rows,loading,unavailable}=useEmployerFeed(true);
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('');
  const [limit,setLimit]=useState(8);
  const [removed,setRemoved]=useState<string[]>([]);
  const ids=new Set([...managed.map(o=>o.id),...removed]);
  const jobs=[...(categories?managed:[]),...rows.filter(o=>!ids.has(o.id))];
  const results=jobs.filter(o=>(!category||o.category===category) &&
    [o.title,o.organization,o.location].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <details open={categories} className="support-surface p-5">
    <summary className="cursor-pointer font-bold text-base">
      {categories?'Manage job categories':'Automatic listings'} · {loading?'Loading…':jobs.length}
    </summary>
    <p className="my-3 text-sm text-[var(--sw-muted)]">{categories?
      'Choose a group, then edit a listing to move it to another category.':
      'New jobs arrive automatically. Publish a verified edit to replace the imported version. Deleted listings stay hidden on future scans.'}</p>
    {unavailable && <p role="alert">Automatic listings are temporarily unavailable. Try refreshing this page.</p>}
    {categories && <div className="flex flex-wrap gap-2 mb-4">
      {[{id:'',name:'All'},...INITIAL_ADMIN_CATEGORIES].map(c=><button key={c.id}
        aria-pressed={category===c.id} onClick={()=>{setCategory(c.id);setLimit(8)}}
        className="rounded-full border border-[var(--sw-border)] px-3 py-2 text-xs font-semibold transition hover:shadow-md aria-pressed:bg-indigo-700 aria-pressed:text-white">
        {c.name} · {c.id?jobs.filter(o=>o.category===c.id).length:jobs.length}
      </button>)}
    </div>}
    <input type="search" aria-label="Find a listing" placeholder="Search by job, employer or location" value={query}
      onChange={e=>{setQuery(e.target.value);setLimit(8)}} className="w-full rounded-xl border border-[var(--sw-border)] p-3 bg-transparent text-sm"/>
    {!loading&&!results.length&&<p className="py-4">No matching listings.</p>}
    {results.slice(0,limit).map(o=><div key={o.id} className="flex flex-wrap items-center gap-3 py-3 border-b border-[var(--sw-border)] text-sm">
      <Briefcase size={18} className="text-[var(--sw-accent)]"/>
      <div className="flex-1 min-w-36 break-words"><strong>{o.title}</strong><p>{o.organization} · {o.category}</p></div>
      {edit&&<button className="flex items-center gap-1 p-2 rounded-xl hover:shadow-md" onClick={()=>edit(o)}><Pencil size={14}/> Edit</button>}
      {remove&&<button className="flex items-center gap-1 p-2 text-rose-600" onClick={async()=>{
        if(await remove(o)) setRemoved(prev=>[...prev,o.id]);
      }}><Trash2 size={14}/> Delete</button>}
    </div>)}
    {results.length>limit&&<button className="mt-3 font-semibold" onClick={()=>setLimit(limit+12)}>Show more · {results.length-limit} remaining</button>}
  </details>;
}
