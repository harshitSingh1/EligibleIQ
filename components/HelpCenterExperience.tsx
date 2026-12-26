'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, CheckCircle2, ChevronDown, LifeBuoy, MessageCircle, RefreshCw, Search, Send, Ticket, X } from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { auth } from '@/lib/firebase';
import {
  SUPPORT_CATEGORIES, type RequesterSupportTicketView, type SupportCategory,
} from '@/lib/support/support-ticket-types';
import styles from './HelpCenterExperience.module.css';

const topics = ['All topics','Passport','Opportunities','Applications','Account','Reporting'];
const answers = [
  ['Passport','What can I apply for this semester?', 'Add your current semester, degree, graduation year and skills to your Passport. Open Dashboard and select Eligible only to narrow the list. Check the official notice before applying.', '/?tab=passport','Edit Passport','eligible year batch match branch'],
  ['Opportunities','Where can I find internships or fresher jobs?', 'Search Dashboard by role or company. Filter by opportunity type and work mode. For recurring programmes, check the guide for the next application window.', '/?tab=dashboard','Find openings','search stipend remote paid filter discovery'],
  ['Applications','How do I tailor my résumé with Smart Apply?', 'Choose a role and select Prepare Application. Check the skills under Fit, then copy the Resume prompt. Remove private details before sharing your résumé with an assistant. Review the draft for accuracy.', '/smart-apply','Open Smart Apply','resume outreach email recruiter cv'],
  ['Applications','Does saving a job count as applying?', 'No. Follow the employer’s instructions in the listing. Once you receive confirmation, mark the application as applied in Tracker.', '/?tab=tracker','Open Tracker','saved bookmark status submit'],
  ['Account','How do I sign in without my password?', 'Select Forgot password on the sign-in page. Enter the email you used to register and check your inbox and spam folder for the latest code or link. Keep it private.', '/sign-in','Sign in','login otp verification reset access'],
  ['Passport','Why does a complete Passport still say “Confirm fit”?','A listing may leave out a rule such as eligible batches. Check the original notice or ask the organiser. You only need to edit your Passport if your own information has changed.', '/?tab=dashboard','Check listings','match missing detail 100% eligibility cgpa'],
  ['Applications','Where can I check deadlines and reminders?', 'Check the calendar for dates. In Settings, open Notifications to choose alerts and quiet hours. If a deadline changes, follow the organiser’s latest notice.', '/opportunity-calendar','View calendar','schedule alerts notifications'],
  ['Account','How can I download my data or delete my account?', 'In Settings, open Privacy & Data to download a backup. To request deletion, choose Privacy request below and tell us which account you want to close. Sending a request does not delete your account.', '#support-request-form','Start privacy request','erase removal export clear data'],
  ['Reporting','How do I report a broken link or a suspicious listing?', 'Choose Technical issue and paste the listing link in your message. Tell us what looks wrong. Avoid sending money or identity documents while you check the source.', '#support-request-form','Report a listing','scam incorrect deadline expired closed verification'],
  ['Opportunities','How do exam scores help me find opportunities?', 'Record the exam, marks, date and validity in your Passport. Check the paper, year and cutoffs in each official notice. A score alone does not guarantee a shortlist.', '/?tab=passport','Add a scorecard','gate nqt net exam qualification'],
  ['Account','Can I browse without signing in?', 'Yes. You can explore listings as a guest. Sign in with a verified account to keep your Passport across devices and see replies to requests sent from that account.', '/?tab=dashboard','Browse as guest','register signup sign up account'],
  ['Reporting','How can my organisation share an opening?', 'Open the organisation portal to register your team. Include an official link, eligibility rules and application dates when submitting a listing for review.', '/organizations','Organisation portal','organization publish host university'],
] as const;

function normalize(text:string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
}

export default function HelpCenterExperience() {
  const {canonicalIdentity, authReady} = useFirebase();
  const [query,setQuery] = useState('');
  const [topic,setTopic] = useState(topics[0]);
  const [open,setOpen] = useState('');
  const [more,setMore] = useState(false);
  const [category,setCategory] = useState<SupportCategory>('General question');
  const words = normalize(query).split(/\s+/);
  const results = answers.filter(([group,question,answer,,,tags]) =>
    (topic===topics[0] || topic===group) &&
    words.every(word=>normalize([group,question,answer,tags].join(' ')).includes(word)));
  const shown = more || query.trim() ? results : results.slice(0,5);
  function filter(value:string, group:string) {
    setQuery(value);
    setTopic(group);
    setOpen('');
    setMore(false);
  }

  return <main className={styles.root} id="main-content">
    <header className={styles.hero}>
      <div>
        <span className={styles.eyebrow}>EligibleIQ Help</span>
        <h1>How can we help?</h1>
        <div className={styles.search}>
          <Search size={20}/>
          <input aria-label="Search answers" value={query} onChange={e=>filter(e.target.value,topics[0])}
            placeholder="Search Passport, deadlines, sign-in…"/>
          {query && <button aria-label="Clear search" onClick={()=>filter('',topics[0])}><X size={18}/></button>}
        </div>
      </div>
      <LifeBuoy aria-hidden="true" className={styles.ring} strokeWidth={2.8}/>
    </header>
    <div className={styles.grid}>
      <section className={styles.card} id="faq-answers">
        <div className={styles.bar}>
          <h2>Quick answers</h2>
          <select aria-label="Filter by topic" value={topic} onChange={e=>filter(query,e.target.value)}>
            {topics.map(t=><option key={t}>{t}</option>)}
          </select>
        </div>
        <div aria-live="polite" className={styles.muted}>{query.trim() && (results.length===1?'1 answer':results.length+' answers')}</div>
        {shown.map(([group,question,answer,href,label])=>{
          const expanded=open===question;
          const id='answer-'+answers.findIndex(a=>a[1]===question);
          return <article key={question} className={styles.item}>
            <h3><button aria-expanded={expanded} aria-controls={id} onClick={()=>setOpen(expanded?'':question)}>
              {question}<ChevronDown size={18}/>
            </button></h3>
            <div id={id} hidden={!expanded} className={styles.answer}>
              <p>{answer}</p>
              {href.startsWith('#')?<a href={href} onClick={()=>setCategory(group==='Reporting'?'Technical issue':'Privacy request')}>{label} <ArrowUpRight size={15}/></a>:
                <Link href={href}>{label} <ArrowUpRight size={15}/></Link>}
            </div>
          </article>;
        })}
        {!results.length && <p className={styles.muted}>Try a shorter search or <a href="#support-request-form">contact support</a>.</p>}
        {!query.trim() && results.length>5 && <button className={styles.more} onClick={()=>{setMore(!more);setOpen('')}}>{more?'Show fewer':'See all '+results.length+' answers'}</button>}
        <div className={styles.links}>
          <Link href="/settings">Settings <ArrowUpRight size={15}/></Link>
          <a href="#requests">My requests <ArrowUpRight size={15}/></a>
        </div>
      </section>
      <Support key={[authReady,canonicalIdentity.canonicalUid,canonicalIdentity.emailVerified].join(':')} category={category} setCategory={setCategory}/>
    </div>
  </main>;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not recorded';
  return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function Support({category,setCategory}:{category:SupportCategory;setCategory:(value:SupportCategory)=>void}) {
  const {canonicalIdentity,authReady}=useFirebase();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [opportunityId, setOpportunityId] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [websiteTrap, setWebsiteTrap] = useState('');
  const [submitLoading, setSubmitLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt,setReceipt]=useState<RequesterSupportTicketView|null>(null);
  const [myTickets, setMyTickets] = useState<RequesterSupportTicketView[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(canonicalIdentity.authenticated && canonicalIdentity.emailVerified);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyBusyId, setReplyBusyId] = useState<string | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);

  const isVerifiedSignedIn =
    authReady &&
    canonicalIdentity.authenticated &&
    canonicalIdentity.emailVerified;

  const isUnverifiedSignedIn =
    authReady &&
    canonicalIdentity.authenticated &&
    !canonicalIdentity.emailVerified;

  const buildRequestHeaders = useCallback(
    async (withJsonBody: boolean): Promise<Record<string, string>> => {
      const headers: Record<string, string> = {};
      if (withJsonBody) {
        headers['Content-Type'] = 'application/json';
      }
      if (isVerifiedSignedIn && canonicalIdentity.canonicalUid) {
        headers['X-Expected-Account-Uid'] = canonicalIdentity.canonicalUid;
        if (canonicalIdentity.kind === 'firebase') {
          const current = auth?.currentUser;
          if (!current || current.uid !== canonicalIdentity.canonicalUid) {
            throw new Error('Your sign-in session changed. Refresh or sign in again.');
          }
          headers.Authorization = `Bearer ${await current.getIdToken()}`;
        }
      }
      return headers;
    },
    [isVerifiedSignedIn, canonicalIdentity.canonicalUid, canonicalIdentity.kind]
  );

  const activeUid = canonicalIdentity.canonicalUid ?? null;
  const [replyTarget,setReplyTarget]=useState('');
  const loadMyTickets = useCallback(async (signal?:AbortSignal)=>{
    if (!isVerifiedSignedIn || !activeUid) return;
    setTicketsLoading(true);
    setTicketsError(null);
    try {
      const headers=await buildRequestHeaders(false);
      const res=await fetch('/api/v1/support/tickets',{headers,credentials:'same-origin',cache:'no-store',signal});
      const json=await res.json();
      if (!res.ok || !json?.success || !Array.isArray(json.data?.tickets)) throw new Error();
      if (!signal?.aborted) setMyTickets(list=>signal ? [...list.filter(t=>!json.data.tickets.some((x:RequesterSupportTicketView)=>x.id===t.id)),...json.data.tickets] : json.data.tickets);
    } catch {
      if (!signal?.aborted) setTicketsError('Couldn’t load your requests. Select Refresh to try again.');
    } finally {
      if (!signal?.aborted) setTicketsLoading(false);
    }
  },[isVerifiedSignedIn,activeUid,buildRequestHeaders]);
  useEffect(()=>{
    const controller=new AbortController();
    const timer=window.setTimeout(()=>void loadMyTickets(controller.signal),0);
    return ()=>{window.clearTimeout(timer);controller.abort()};
  },[loadMyTickets]);

  function feedback(status:number) {
    if(status===429) return 'Please wait a minute before trying again.';
    if(status===401 || status===403) return 'Sign in again to continue.';
    if(status===400) return 'Check your entries and remove any passwords or private keys.';
    return 'Couldn’t confirm delivery. Check your requests before trying again.';
  }

  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(!authReady || submitLoading || isUnverifiedSignedIn) return;
    setSubmitError(null);
    setReceipt(null);
    if(subject.trim().length<5) return setSubmitError('Use at least 5 characters for the subject.');
    if(message.trim().length<15) return setSubmitError('Please describe the issue in at least 15 characters.');
    if(!isVerifiedSignedIn && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/.test(guestEmail.trim())) return setSubmitError('Enter a valid email so we can reach you.');
    setSubmitLoading(true);
    try {
      const headers=await buildRequestHeaders(true);
      const res=await fetch('/api/v1/support/tickets',{
        method:'POST',headers,credentials:'same-origin',cache:'no-store',
        body:JSON.stringify({category,subject:subject.trim(),message:message.trim(),websiteTrap,
          opportunityId:opportunityId.trim()||undefined,contactEmail:isVerifiedSignedIn?undefined:guestEmail.trim()})
      });
      const json=await res.json();
      if(!res.ok || !json?.success || !json.data?.ticket?.referenceCode) return setSubmitError(feedback(res.status));
      const ticket:RequesterSupportTicketView=json.data.ticket;
      setReceipt(ticket);
      setSubject('');
      setMessage('');
      setGuestEmail('');
      setOpportunityId('');
      if(isVerifiedSignedIn) setMyTickets(list=>[ticket,...list.filter(t=>t.id!==ticket.id)]);
    } catch {
      setSubmitError('Couldn’t confirm delivery. Keep your draft and check your connection.');
    } finally { setSubmitLoading(false) }
  }

  async function reply(ticketId:string) {
    const draft=replyDrafts[ticketId]?.trim();
    if(!draft || replyBusyId || !isVerifiedSignedIn) return;
    setReplyTarget(ticketId);
    setReplyError(null);
    if(draft.length<3) return setReplyError('Enter at least 3 characters.');
    setReplyBusyId(ticketId);
    try {
      const headers=await buildRequestHeaders(true);
      const res=await fetch('/api/v1/support/tickets/'+encodeURIComponent(ticketId)+'/reply',{
        method:'POST',headers,credentials:'same-origin',cache:'no-store',body:JSON.stringify({message:draft})
      });
      const json=await res.json();
      if(!res.ok || !json?.success || json.data?.ticket?.id!==ticketId) return setReplyError(feedback(res.status));
      setMyTickets(list=>list.map(t=>t.id===ticketId?json.data.ticket:t));
      setReplyDrafts(prev=>({...prev,[ticketId]:''}));
    } catch { setReplyError('Couldn’t confirm your reply. Refresh to check before resending.') }
    finally { setReplyBusyId(null) }
  }

  return <>
    <section id="support-request-form" className={styles.card}>
      <h2><MessageCircle/> Contact support</h2>
      {!authReady?<p role="status">Loading…</p>:isUnverifiedSignedIn?
        <p>Verify your email to send and track requests. <Link href="/settings">Check your account</Link></p>:
        <form onSubmit={submit}>
          {receipt && <p className={styles.receipt} role="status"><CheckCircle2 size={18}/> Request sent · {receipt.referenceCode} {isVerifiedSignedIn?<a href="#requests">View request</a>:'Keep this reference for follow-up.'}</p>}
          <fieldset disabled={submitLoading}>
            <label>Topic<select value={category} onChange={e=>setCategory(e.target.value as SupportCategory)}>
              {SUPPORT_CATEGORIES.map(c=><option key={c}>{c}</option>)}
            </select></label>
            {!isVerifiedSignedIn && <label>Contact email<input type="email" autoComplete="email" required maxLength={200} value={guestEmail} onChange={e=>setGuestEmail(e.target.value)}/></label>}
            <input hidden aria-hidden="true" tabIndex={-1} autoComplete="off" name="website" value={websiteTrap} onChange={e=>setWebsiteTrap(e.target.value)}/>
            <label>Subject<input required maxLength={160} value={subject} onChange={e=>setSubject(e.target.value)} placeholder="What do you need help with?"/></label>
            <label>Message<textarea required rows={4} maxLength={3000} value={message} onChange={e=>setMessage(e.target.value)} placeholder="Describe what happened. For listing issues, paste the link here."/></label>
            <div className={styles.bar}><small>Leave out passwords and login codes.</small><small>{message.length}/3000</small></div>
            <details><summary>Add opportunity ID</summary>
              <input aria-label="Opportunity ID" pattern="[A-Za-z0-9_\-]{1,128}" title="Use letters, numbers, underscores or hyphens" maxLength={128} value={opportunityId} onChange={e=>setOpportunityId(e.target.value)}/>
            </details>
            {submitError && <p className={styles.error} role="alert">{submitError}</p>}
            <button className={styles.send} disabled={submitLoading}>{submitLoading?'Sending…':'Send request'}<Send size={16}/></button>
          </fieldset>
        </form>}
    </section>
    <section className={styles.card} id="requests" aria-label="My requests">
      <div className={styles.bar}>
        <h2><Ticket/> My requests</h2>
        {isVerifiedSignedIn && <button className={styles.refresh} disabled={ticketsLoading || !!replyBusyId || submitLoading} onClick={()=>void loadMyTickets()}><RefreshCw size={15}/>{ticketsLoading?'Checking…':'Refresh'}</button>}
      </div>
      {authReady && !isVerifiedSignedIn && <p className={styles.muted}><Link href="/sign-in">Sign in</Link> with a verified account to track requests sent from that account.</p>}
      {ticketsError && <p className={styles.error} role="alert">{ticketsError}</p>}
      {isVerifiedSignedIn && !ticketsLoading && !ticketsError && !myTickets.length && <p className={styles.muted}>No requests yet. Your conversations will appear here.</p>}
      {myTickets.map(t=><details key={t.id} className={styles.thread}>
        <summary>{t.subject} · {t.status} <small>{t.referenceCode} · {formatDateTime(t.updatedAt)}</small></summary>
        {t.messages.map(m=><div key={m.id} className={styles.bubble}>
          <small>{m.authorRole==='support'?'EligibleIQ support':'You'} · {formatDateTime(m.createdAt)}</small>
          <p>{m.body}</p>
        </div>)}
        {t.resolutionSummary && <p>{t.resolutionSummary}</p>}
        {t.status!=='Closed' && <form onSubmit={e=>{e.preventDefault();void reply(t.id)}}>
          <textarea aria-label={'Reply to '+t.referenceCode} placeholder="Add a reply" disabled={replyBusyId===t.id} maxLength={3000} value={replyDrafts[t.id]||''} onChange={e=>setReplyDrafts({...replyDrafts,[t.id]:e.target.value})}/>
          {replyTarget===t.id && replyError && <p role="alert" className={styles.error}>{replyError}</p>}
          <button className={styles.send} disabled={!!replyBusyId || ticketsLoading || !replyDrafts[t.id]?.trim()}>{replyBusyId===t.id?'Sending…':'Reply'}</button>
        </form>}
      </details>)}
    </section>
  </>;
}
