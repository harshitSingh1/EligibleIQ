'use client';
import {useState} from 'react';
import {ArrowRight, BookOpen, Check, Clipboard, ExternalLink, Flag} from 'lucide-react';
import {labs} from '@/lib/guide-labs';
import s from './Guide.module.css';

export default function GuideLab({slug}:{slug:string}){
  const lab=labs[slug];
  const [step,move]=useState(0);
  const [sample,pick]=useState(0);
  const [message,notify]=useState('');
  const [,text,hint]=lab.samples[sample];
  const template=slug==='resume'||slug==='cold-email';
  return <>
    <section aria-label={lab.heading}>
      <h2><Flag/>{lab.heading}</h2>
      <p className={s.lead}>{lab.lead}</p>
      <div className={s.path}>
        {lab.notes.map(([title,body],i)=><div key={title} className={s.stop}>
          <button onClick={()=>move(i)} aria-expanded={step===i} aria-controls={'stage-'+i}>
            <b>0{i+1}</b>{title}<span aria-hidden="true">{step===i?'−':'+'}</span>
          </button>
          <div id={'stage-'+i} hidden={step!==i}>
            <p>{body}</p>
            {i+1<lab.notes.length&&<button className={s.forward} onClick={()=>move(i+1)}>Next step <ArrowRight size={16}/></button>}
          </div>
        </div>)}
      </div>
    </section>
    <section aria-label={lab.gallery}>
      <h2><BookOpen/>{lab.gallery}</h2>
      <p className={s.lead}>{lab.cue}</p>
      <div className={s.picks}>
        {lab.samples.map(([label],i)=><button key={label} aria-pressed={sample===i} onClick={()=>{pick(i);notify('')}}>{label}</button>)}
      </div>
      <div key={sample} className={s.sample} aria-live="polite">
        <div><p>{text}</p>
          {template&&<button onClick={async()=>{
            try{await navigator.clipboard.writeText(text);notify('Copied')}
            catch{notify('Select the template above to copy it.')}
          }}>{message==='Copied'?<Check size={16}/>:<Clipboard size={16}/>}{message||'Copy template'}</button>}
        </div>
        <aside><strong>{slug==='hackathons'?'Demo test':'Keep in mind'}</strong><p>{hint}</p></aside>
      </div>
      <div className={s.sources}>{lab.links.map(([name,href])=><a key={href} href={href} target="_blank" rel="noopener noreferrer">{name}<ExternalLink size={14}/></a>)}</div>
    </section>
  </>;
}
