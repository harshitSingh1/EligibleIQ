'use client';
import {useState} from 'react';

type Details={passport:Record<string,unknown>|null;activity:Record<string,number>|null};
const label=(name:string)=>name.replace(/^\//,'').replace(/([A-Z])/g,' $1').replace(/[-/]/g,' ').trim()||'Home';
function display(v:unknown):React.ReactNode{
 if(Array.isArray(v))return v.some(i=>typeof i==='object')?v.map((item,i)=><div className="my-2" key={i}>{display(item)}</div>):v.join(', ');
 if(v&&typeof v==='object')return Object.entries(v).map(([k,x])=><div key={k}><span className="capitalize">{label(k)}</span> · {display(x)}</div>);
 return typeof v==='boolean'?v?'Yes':'No':String(v??'');
}
function duration(s:number){
 return [s>=3600&&Math.floor(s/3600)+'h',s>=60&&Math.floor(s/60)%60+'m',s%60+'s'].filter(Boolean).join(' ');
}
export default function AdminStudentInsights({uid,getToken}:{uid:string;getToken:()=>Promise<string>}){
 const [data,set]=useState<Details>();
 const [status,note]=useState('');
 async function open(){
  note('Loading…');
  try{
   const r=await fetch('/api/v1/users/me/insights',{method:'PUT',headers:{Authorization:'Bearer '+await getToken(),'Content-Type':'application/json'},body:JSON.stringify({uid}),cache:'no-store'});
   if(!r.ok){note(r.status===403?'Admin access required.':'Couldn’t load insights. Try again.');return}
   set(await r.json());note('');
  }catch{note('Couldn’t load insights. Try again.')}
 }
 const rows=Object.entries(data?.activity??{}).sort((a,b)=>b[1]-a[1]);
 const fields=Object.entries(data?.passport??{}).filter(([,v])=>v!=null&&String(v).trim());
 return <div className="my-3 rounded-2xl border border-violet-400/30 bg-violet-400/5 p-4 text-sm">
  <button type="button" className="rounded-xl bg-violet-700 text-white px-4 py-2 font-semibold hover:bg-violet-800" disabled={status==='Loading…'} onClick={()=>data?set(undefined):open()}>{data?'Hide details':'Review account & activity'}</button>
  <span role="status"> {status}</span>
  {data&&<>
   <h4 className="mt-5 font-bold">Passport · Account verification</h4>
   {!fields.length?'No saved details yet.':<dl className="grid gap-2 mt-2" style={{gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,13rem),1fr))'}}>
    {fields.map(([k,v])=><div key={k} className="rounded-xl border border-violet-400/20 p-3 min-w-0 [overflow-wrap:anywhere]"><dt className="capitalize text-xs opacity-80">{label(k)}</dt><dd className="font-medium">{display(v)}</dd></div>)}
   </dl>}
   <h4 className="mt-4 font-bold">Active time · Last 30 days</h4>
   {!data.activity?'Page activity is private.':!rows.length?'No time recorded yet.':<>
    <p className="mb-3">{duration(rows.reduce((n,[,s])=>n+s,0))} total · Estimated focused time by page type</p>
    {rows.map(([page,s])=><div key={page} className="mb-2">
     <div className="flex justify-between gap-2"><span className="capitalize">{label(page)}</span><strong>{duration(s)}</strong></div>
     <div className="h-1.5 rounded-full bg-violet-300/20"><div className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-400" style={{width:100*s/rows[0][1]+'%'}}/></div>
    </div>)}
   </>}

   <p className="text-xs mt-4">Access logged. Self-reported details alone cannot prove ownership. Use a verified recovery channel before restoring access.</p>
  </>}
 </div>;
}
