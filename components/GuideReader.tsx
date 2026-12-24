'use client';

import {useState} from 'react';
import Link from 'next/link';
import {ArrowLeft,ArrowRight,Check,Clipboard,Flag,Lightbulb,PenLine,Trophy} from 'lucide-react';
import {guides,draft} from '@/lib/guides';
import GuideArt from './GuideArt';
import s from './Guide.module.css';

export default function GuideReader({index}:{index:number}){
  const g=guides[index];
  const next=guides[(index+1)%guides.length];
  const [inputs,setInputs]=useState(['','','']);
  const [answer,choose]=useState<number>();
  const [message,notify]=useState('');
  const ready=inputs.every(x=>x.trim());
  const result=draft(index,inputs);
  function respond(n:number){
    choose(n);
    if(n!==g.answer)return;
    try{
      const key='eiq-challenges-v1';
      const existing=JSON.parse(localStorage.getItem(key)||'[]');
      localStorage.setItem(key,JSON.stringify([...new Set([...(Array.isArray(existing)?existing:[]),index])]));
    }catch{}
  }
  return <main id="main-content" className={s.page} style={{'--ink':g.color} as React.CSSProperties}>
    <nav aria-label="Guide navigation">
      <Link href="/community#guides"><ArrowLeft size={16}/> All six guides</Link>
      <span>Guide 0{index+1} / 06</span>
    </nav>
    <header className={s.cover}>
      <div><span className={s.label}>{g.tag}</span>
        <h1>{g.title}</h1><p>{g.intro}</p>
        <a href="#workshop">{g.task} <ArrowRight size={17}/></a>
      </div>
      <GuideArt index={index}/>
    </header>
    <section>
      <h2><Flag/> Your three moves</h2>
      <div className={s.moves}>{g.steps.map((step,i)=><article key={step}>
        <b>0{i+1}</b><h3>{g.headings[i]}</h3><p>{step}</p>
      </article>)}</div>
    </section>
    <section>
      <h2><Lightbulb/> See the difference</h2>
      <div className={s.compare}>
        <div><strong>First draft</strong><p>{g.weak}</p></div>
        <div><strong>Stronger version</strong><p>{g.example}</p></div>
      </div>
      <p className={s.note}>{g.takeaway}</p>
    </section>
    <section id="workshop" className={s.work}>
      <h2><PenLine/> {g.task}</h2>
      <div className={s.desk}>
        <div>{g.fields.map((field,i)=><label key={field}>{field}
          <input maxLength={220} placeholder={g.hints[i]} value={inputs[i]} onChange={e=>{
            setInputs(inputs.map((x,j)=>i===j?e.target.value:x));notify('');
          }}/>
        </label>)}</div>
        <div className={s.paper}>
          <strong>{ready?'Your draft':'Preview with sample text'}</strong>
          <p>{result}</p>
          <button disabled={!ready} onClick={async()=>{
            try{await navigator.clipboard.writeText(result);notify('Copied!')}
            catch{notify('Select the text above to copy it.')}
          }}><Clipboard size={16}/> Copy draft</button>
          <small role="status">{message}</small>
        </div>
      </div>
      <p className={s.note}>{g.finish} Copy your draft before leaving. It stays on this page.</p>
    </section>
    <section className={s.quiz}>
      <span className={s.label}><Trophy size={16}/> Final challenge</span>
      <h2>{g.question}</h2>
      {g.choices.map((text,i)=><button key={text} aria-pressed={answer===i} onClick={()=>respond(i)}>
        {text}{answer===i&&i===g.answer&&<Check size={18}/>}
      </button>)}
      <div role="status">{answer!==undefined&&<p>{answer===g.answer?'Guide complete! '+g.why:'Try again. '+g.takeaway}</p>}</div>
    </section>
    <nav aria-label="Continue learning"><Link href="/community#guides">All guides</Link>
      <Link href={'/community/'+next.slug}>Next · {next.tag} <ArrowRight size={17}/></Link>
    </nav>
  </main>
}
