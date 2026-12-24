'use client';

import { useState } from 'react';
import { BadgeCheck, Building2, GraduationCap, Landmark } from 'lucide-react';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import s from './ListingIdentity.module.css';

// Keep job boards and external application processors out of employer branding.
const brands: Record<string,string> = {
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
  const name = Object.keys(brands).find(n=>o.organization===n || o.organization.includes('('+n+')') || o.organization.startsWith(n+' (') || o.organization.startsWith(n+','));
  const local = name==='AICTE' ? '/assets/aicte.png' : name==='ICAR' ? '/assets/icar.png' : '';
  const url = logo?.startsWith('https://') ? logo : local || (name ? 'https://www.google.com/s2/favicons?sz=128&domain='+brands[name] : '');
  const Icon = o.category==='Scholarships' ? GraduationCap : /Ministry|Department/.test(o.organization) ? Landmark : Building2;
  return <span aria-hidden="true" className={s.logo}>
    <Icon size={25}/>
    {url && failed!==url && (
      // eslint-disable-next-line @next/next/no-img-element
      <img alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" width="44" height="44" src={url}
        onError={()=>setFailed(url)} onLoad={e=>{if(e.currentTarget.naturalWidth<20)setFailed(url)}}/>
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
