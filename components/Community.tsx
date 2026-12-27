'use client';
import Link from 'next/link';
import {remember,pending,consume} from './StudentJourney';
import {useCallback,useEffect,useState} from 'react';
import {ArrowUpRight,Send,HeartHandshake,MessagesSquare} from 'lucide-react';
import {useFirebase} from './FirebaseProvider';
import {topics,type Entry,type Post} from '@/lib/community';
import Playbooks from './Playbooks';
import s from './Community.module.css';

async function request(path:string, headers:Record<string,string>={},data?:object,method='POST'){
  const res=await fetch('/api/v1/community'+path,{cache:'no-store',headers:{...headers,'Content-Type':'application/json'},
    method:data?method:'GET',body:data?JSON.stringify(data):undefined});
  const value=await res.json();
  if(!res.ok)throw new Error(value.error||'Please try again.');
  return value;
}

function useInbox(admin=false){
  const {canonicalIdentity:account,user}=useFirebase();
  useEffect(()=>{if(account.authenticated&&pending()?.kind==='community')consume()},[account.authenticated]);
  const uid=admin ? user?.uid || '' : account.authenticated ? account.canonicalUid || '' : '';
  const [box,setBox]=useState<{uid:string;items:Entry[];error?:string}>();
  const [revision,refresh]=useState(0);
  const run=useCallback(async(data?:object)=>{
    const headers:Record<string,string>={'X-Expected-Account-Uid':uid};
    if(user && (admin||account.kind==='firebase'))headers.Authorization='Bearer '+await user.getIdToken(false);
    return request(admin?'?scope=admin':'?scope=mine',headers,data,admin?'PATCH':'POST');
  },[uid,user,account.kind,admin]);
  useEffect(()=>{
    let active=true;
    if(uid)run().then(items=>{if(active)setBox({uid,items})}).catch(()=>{if(active)setBox({uid,items:[],error:'Could not load submissions.'})});
    return ()=>{active=false};
  },[run,uid,revision]);
  return {uid,box:uid && box?.uid===uid?box:undefined,run,reload:()=>refresh(x=>x+1)};
}

function Editor({item,save}:{item:Entry;save:(data:object)=>Promise<void>}){
  const [title,setTitle]=useState(item.title);
  const [body,setBody]=useState(item.body);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function update(status:Entry['status']){
    setBusy(true);setError('');
    try{await save({id:item.id,version:item.version,status,title,body})}
    catch(e){setError(e instanceof Error?e.message:'Retry saving.')}
    finally{setBusy(false)}
  }
  return <details className={s.editor}>
    <summary>{item.status} · {item.title} · {item.consent?'May publish':'Private only'}</summary>
    <p>{item.topic} · Received {new Date(item.date).toLocaleString()} · Review by {new Date(item.date+172800000).toLocaleString()}</p>
    <details><summary>Original submission</summary><strong>{item.originalTitle}</strong><p>{item.original}</p></details>
    <label>Headline<input value={title} maxLength={100} onChange={e=>setTitle(e.target.value)}/></label>
    <label>Edited copy<textarea rows={6} value={body} maxLength={3000} onChange={e=>setBody(e.target.value)}/></label>
    <p>Remove personal details and check claims and links before publishing.</p>
    <div className={s.row}>
      {item.status!=='Published'&&<button disabled={busy} onClick={()=>update('Pending')}>Save draft</button>}
      <button disabled={busy} onClick={()=>update('Reviewed')}>{item.status==='Published'?'Unpublish':'Mark reviewed privately'}</button>
      {item.consent&&<button className={s.cta} disabled={busy} onClick={()=>update('Published')}>{item.status==='Published'?'Update live post':'Approve & publish'}</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
  </details>
}

export function CommunityInbox(){
  const {box,run,reload}=useInbox(true);
  const [notice,setNotice]=useState('');
  const [filter,select]=useState('Pending');
  return <section className={s.wrap} id="community-inbox">
    <details className={s.panel}>
      <summary>Community submissions · {box?box.error||box.items.filter(i=>i.status==='Pending').length+' pending':'Loading…'}</summary>
      <div className={s.row}>
        {['Pending','Reviewed','Published'].map(x=><button key={x} aria-pressed={filter===x} onClick={()=>select(x)}>{x}</button>)}
        <button onClick={reload}>Refresh</button>
      </div>
      <p role="status">{notice}</p>
      {box?.items.filter(i=>i.status===filter).reverse().map(item=><Editor key={item.id+':'+item.version} item={item} save={async data=>{
        await run(data);setNotice('Saved changes to '+item.title);reload();
      }}/>)}
    </details>
  </section>
}

function Submission({inbox}:{inbox:ReturnType<typeof useInbox>}){
  const {uid,box,reload,run}=inbox;
  const [busy,setBusy]=useState(false);
  const [done,setDone]=useState(false);
  const [error,setError]=useState('');
  return <div>
    {done?<div role="status"><h2>Thanks for making EligibleIQ better!</h2>
      <p>We’ll review your submission and update its status here within 48 hours.</p>
      <button onClick={()=>setDone(false)}>Share another tip</button></div>:
    <form onSubmit={async e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      setBusy(true);setError('');
      try{
        await run({topic:form.get('topic'),title:form.get('title'),body:form.get('body'),consent:form.get('permission')==='yes'});
        setDone(true);reload();
      }catch(err){setError(err instanceof Error?err.message:'Please try again.')}
      finally{setBusy(false)}
    }}>
      <fieldset disabled={!uid} className={s.preview}>
      <div className={s.fields}>
        <label>Topic<select name="topic">{topics.map(t=><option key={t}>{t}</option>)}</select></label>
        <label>Headline<input name="title" required minLength={3} maxLength={100} placeholder="How I got my first reply"/></label>
      </div>
      <label>Your story, resource or suggestion<textarea required name="body" rows={4} minLength={20} maxLength={3000} placeholder="What did you try? What happened? What could someone else do today? Include a public link if useful."/></label>
      <p>Leave out personal contact details and private messages.</p>
      <fieldset><legend>May we edit and publish this anonymously after review?</legend>
        <div className={s.row}><label><input type="radio" name="permission" value="yes" required/> Yes, share it</label>
        <label><input type="radio" name="permission" value="no" required/> No, keep it private</label></div>
      </fieldset>
      </fieldset>
      {uid?<button disabled={busy} className={s.cta}><Send size={16}/>{busy?'Sending…':'Send for review'}</button>:
      <Link className={s.cta} onClick={()=>remember({kind:'community'})} href="/sign-up">Sign in to share <ArrowUpRight size={16}/></Link>}
      {error&&<p role="alert">{error}</p>}
    </form>}
    {box&&<details open={done} className={s.history}><summary>My submissions ({box.items.length})</summary>
      <button onClick={reload}>Refresh status</button>
      {box.error||box.items.map(i=><p key={i.id}>{i.title} · <strong>{i.status}</strong></p>)}
    </details>}
  </div>
}

export default function Community(){
  const inbox=useInbox();
  const [feed,setFeed]=useState<Post[]>();
  const [error,setError]=useState(false);
  const [retry,refresh]=useState(0);
  useEffect(()=>{
    let active=true;
    request('').then(items=>{if(active)setFeed(items)}).catch(()=>{if(active)setError(true)});
    return ()=>{active=false};
  },[retry]);
  return <main id="main-content" className={s.wrap}>
    <section className={s.hero}>
      <div className={s.intro}>
        <span className={s.kicker}><HeartHandshake size={19}/> Community</span>
        <h1>What worked <em>for you?</em></h1>
        <p>Share the small detail you wish someone had told you before your first application.</p>
        <a href="#guides">Try a challenge ↓</a>
      </div>
      <Submission key={inbox.uid} inbox={inbox}/>
    </section>
    <Playbooks/>
    <section className={s.section}>
      <span className={s.kicker}><MessagesSquare size={19}/> Reviewed by EligibleIQ</span>
      <h2>From other students</h2>
      {error?<button onClick={()=>{setError(false);refresh(x=>x+1)}}>Couldn’t load posts. Retry</button>:!feed?<p>Loading posts…</p>:!feed.length?<p>The first approved stories will appear here.</p>:
        <div className={s.grid}>{feed.map(post=><article key={post.id} className={s.panel}>
          <span className={s.kicker}>{post.topic}</span><h3>{post.title}</h3>
          <p>{post.body.split(/(https:\/\/[^\s<>"]+)/g).map((part,i)=>i%2?<a key={i} target="_blank" rel="noopener noreferrer nofollow ugc" href={part}>{part}</a>:part)}</p>
        </article>)}</div>}
    </section>
  </main>
}
