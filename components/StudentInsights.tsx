'use client';
import {createContext,useContext,useEffect,useState,Suspense,useCallback} from 'react';
import {usePathname,useSearchParams} from 'next/navigation';
import {useOpportunityRadar} from './FirebaseProvider';
import {visitorPage} from '@/lib/analytics/visitor-pages';

type Preferences={time:boolean};
type Send=(body?:object)=>Promise<Response>;
const Sharing=createContext<React.ReactNode>(null);
export function SharingControls(){return useContext(Sharing)}
const blocked=()=>navigator.doNotTrack==='1'||Boolean((navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl);

export function InsightProvider({children}:{children:React.ReactNode}){
 const {canonicalIdentity:id,firebaseUser,studentSyncStatus}=useOpportunityRadar();
 const uid=id.authenticated&&id.emailVerified&&!studentSyncStatus.error&&!studentSyncStatus.syncing&&studentSyncStatus.syncedUid===id.canonicalUid?id.canonicalUid:null;
 const send=useCallback(async(body?:object)=>{
  if(!uid)throw Error();
  const headers:Record<string,string>={'x-expected-account-uid':uid,'Content-Type':'application/json'};
  if(firebaseUser)headers.Authorization='Bearer '+await firebaseUser.getIdToken();
  const res=await fetch('/api/v1/users/me/insights',{method:body?'POST':'GET',headers,body:JSON.stringify(body),cache:'no-store',keepalive:true});
  if(!res.ok)throw Error();
  return res;
 },[uid,firebaseUser]);
 return <SharingSession uid={uid} send={send}>{children}</SharingSession>;
}

function SharingSession({children,send,uid}:{uid:string|null;children:React.ReactNode;send:Send}){
 const [saved,set]=useState<{uid:string|null;p:Preferences}>();
 const prefs=uid&&saved?.uid===uid?saved.p:undefined;
 const [error,fail]=useState(false);
 const [busy,wait]=useState(false);
 const [retry,reload]=useState(0);
 useEffect(()=>{
  if(!uid)return;
  let live=true;
  send().then(r=>r.json()).then(p=>{if(live)set({uid,p})}).catch(()=>{if(live)fail(true)});
  return ()=>{live=false};
 },[send,retry,uid]);
 async function toggle(key:keyof Preferences){
  if(!prefs)return;
  wait(true);fail(false);
  try{await send({key,value:!prefs[key]});set({uid,p:{...prefs,[key]:!prefs[key]}})}
  catch{fail(true)}finally{wait(false)}
 }
 const controls=<fieldset className="rounded-2xl border border-violet-400/30 bg-violet-400/5 p-4 mb-5 text-sm space-y-3">
  <legend className="font-bold px-2">Account verification & activity</legend>
  <p>Admins can review your education, skills, experience, career interests and profile links for account verification. You can separately share page activity with your name for product and marketing research.</p>
  {prefs&&(['time'] as const).map(k=><label key={k} className="flex items-start gap-3 cursor-pointer">
   <input className="mt-1 accent-violet-600" type="checkbox" disabled={busy} checked={prefs[k]} onChange={()=>toggle(k)}/>
   <span>Share active time by page. Admins see the last 30 days. Turning this off deletes these totals. Privacy signals on this device pause collection.</span>
  </label>)}
  {error?<button type="button" onClick={()=>{fail(false);reload(retry+1)}}>Couldn’t sync preferences. Retry</button>:!prefs&&<p>Loading preferences…</p>}
 </fieldset>;
 return <Sharing.Provider value={uid?controls:null}>{children}{prefs?.time&&<Suspense fallback={null}><Timer send={send}/></Suspense>}</Sharing.Provider>;
}

function Timer({send}:{send:Send}){
 const page=visitorPage(usePathname(),useSearchParams().get('tab'));
 useEffect(()=>{
  if(!page||blocked())return;
  const focused=()=>!document.hidden&&document.hasFocus();
  let last=performance.now(),active=focused(),until=last+60000,ms=0;
  function tick(){
   const now=performance.now();
   if(active)ms+=Math.max(0,Math.min(now,until)-last);
   last=now;
  }
  function flush(){
   tick();
   const seconds=Math.min(65,Math.floor(ms/1000));
   ms%=1000;
   if(seconds&&!blocked())void send({page,seconds}).catch(()=>{});
  }
  function resume(){tick();active=focused();until=last+60000}
  function pause(){flush();active=false}
  function visibility(){if(focused())resume();else pause()}
  const events=['pointerdown','pointermove','keydown','scroll','focus','pageshow'];
  events.forEach(e=>window.addEventListener(e,resume,{passive:true}));
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('blur',pause);
  window.addEventListener('pagehide',pause);
  const timer=setInterval(flush,60000);
  return ()=>{
   clearInterval(timer);pause();
   events.forEach(e=>window.removeEventListener(e,resume));
   document.removeEventListener('visibilitychange',visibility);
   window.removeEventListener('blur',pause);
   window.removeEventListener('pagehide',pause);
  };
 },[page,send]);
 return null;
}
