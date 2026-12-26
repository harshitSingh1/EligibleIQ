'use client';

import { useState } from 'react';
import { BadgeCheck, Building2, GraduationCap, Landmark } from 'lucide-react';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import s from './ListingIdentity.module.css';

// Keep job boards and external application processors out of employer branding.
const brands: Record<string,string> = {
  'Tanishq IT Services':'tanishqitservices.com','Gyanshu Technologies':'gyanshu.tech',
  'Lemantus Technologies':'lemantus.tech',SnapVibr:'snapvibr.com', 'Paytm Payments Services':'paytm.com',
  'Karya':'karya.in','CloudSEK':'cloudsek.com','HackerRank':'hackerrank.com','Razorpay':'razorpay.com',
  'PhonePe':'phonepe.com','Zepto':'zepto.com','Agoda':'agoda.com','Freshworks':'freshworks.com',
  'Postman':'postman.com','Databricks':'databricks.com','Atlassian':'atlassian.com','MongoDB':'mongodb.com',
  'Groww':'groww.in','Coinbase':'coinbase.com','Fresh Prints':'freshprints.com','Sprinto':'sprinto.com',
  'Coursera':'coursera.org','CleverTap':'clevertap.com','Rippling':'rippling.com','Bureau':'bureau.id',
  'Zeta Global':'zetaglobal.com','Cloudflare':'cloudflare.com','Myntra':'myntra.com','Dozee':'dozee.health',
  Paytm:'paytm.com', 'Sarvam AI':'sarvam.ai',
  Celonis:'celonis.com', 'Hevo Data':'hevodata.com', 'Fam (FamPay)':'famapp.in',
  Zscaler:'zscaler.com', Stripe:'stripe.com', Rubrik:'rubrik.com', Meesho:'meesho.com',
  AICTE:'aicte-india.org', UGC:'ugc.gov.in', ICAR:'icar.gov.in', MNRE:'mnre.gov.in',
  MoSPI:'mospi.gov.in', DEPwD:'depwd.gov.in', 'Ministry of Tribal Affairs':'tribal.nic.in',
  'Ministry of Railways':'indianrailways.gov.in','Ministry of Home Affairs':'mha.gov.in',
  'Department of Higher Education':'education.gov.in'
};

export function EmployerLogo({record:o,logo}:{record:OpportunityRecord;logo?:string}) {
  const [failed,setFailed] = useState('');
  const [loaded,setLoaded] = useState('');
  const name = Object.keys(brands).find(n=>o.organization===n || o.organization.includes('('+n+')') || o.organization.startsWith(n+' (') || o.organization.startsWith(n+','));
  const local = name==='AICTE' ? '/assets/aicte.png' : name==='ICAR' ? '/assets/icar.png' : '';
  const url = logo?.startsWith('https://') ? logo : local || (name ? 'https://www.google.com/s2/favicons?sz=128&domain='+brands[name] : '');
  const Icon = o.category==='Scholarships' ? GraduationCap : /Ministry|Department/.test(o.organization) ? Landmark : Building2;
  return <span aria-hidden="true" className={s.logo}>
    {(!url||loaded!==url||failed===url)&&<Icon size={25}/>}
    {url && failed!==url && (
      // eslint-disable-next-line @next/next/no-img-element
      <img style={{opacity:loaded===url?1:0}} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" width="44" height="44" src={url}
        onError={()=>setFailed(url)} onLoad={e=>{if(e.currentTarget.naturalWidth<20)setFailed(url);else setLoaded(url)}}/>
    )}
  </span>;
}

export function Identity({record:o,logo}:{record:OpportunityRecord;logo?:string}) {
  return <div className={s.identity}>
    <EmployerLogo record={o} logo={logo}/>
    <div><strong>{o.organization}</strong>
      <div className={s.labels}><span>{o.category}</span>
      {o.verificationStatus==='officially_verified' && <b><BadgeCheck size={15}/>Verified</b>}
      {o.id.startsWith('feed-') && <span>Employer feed</span>}
      {o.isDemoData && <b>Demo</b>}</div>
    </div>
  </div>;
}

export function Tags({record:o,compact=false}:{record:OpportunityRecord;compact?:boolean}) {
  const skills = [...new Set([o.requiredExam,...o.requiredSkills || []].filter(v=>v && !/^(none|unknown|not specified|n\/a)$/i.test(v)))];
  const tags = skills.length || !compact ? skills : [...o.eligibleStages || [],...o.eligibleDegrees || []];
  if (!tags.length) return null;
  return <div className={s.tags}>
    {tags.slice(0,compact?2:undefined).map(t=><span key={t}>{t}</span>)}
    {compact && tags.length>2 && <small title={tags.slice(2).join(', ')}>+{tags.length-2}</small>}
  </div>;
}
