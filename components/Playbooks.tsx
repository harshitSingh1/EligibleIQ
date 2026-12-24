'use client';
import {createElement,useEffect,useState} from 'react';
import {ArrowUpRight,CheckCircle2,FolderOpen,FileText,Send,Rocket,Wallet,Timer,Trophy} from 'lucide-react';
import s from './Community.module.css';

import Link from 'next/link';
import {guides as lessons} from '@/lib/guides';
const icons=[FolderOpen,FileText,Send,Timer,Wallet,Rocket];

export default function Playbooks(){
  const [done,complete]=useState<number[]>([]);
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem('eiq-challenges-v1')||'[]');
      if(Array.isArray(saved))complete(lessons.map((_,i)=>i).filter(i=>saved.includes(i)));
    }catch{}
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);
  return <section id="guides" className={s.section}>
    <div className={s.row}><h2>Career guides</h2>
      <span className={s.kicker}><Trophy size={17}/> {done.length}/6 on this device</span>
      <progress max={6} value={done.length} aria-label="Completed challenges"/>
    </div>
    <div className={s.grid}>{lessons.map(({title,tag,slug,color},i)=>
      <Link prefetch={false} href={'/community/'+slug} key={tag} className={s.card} style={{'--tone':color} as React.CSSProperties}>
        <span className={s.art}>{createElement(icons[i],{size:34})}</span>
        <span>{tag}</span><strong>{title}</strong>
        <span>{done.includes(i)?<><CheckCircle2 size={16}/> Completed</>:<>Open guide <ArrowUpRight size={16}/></>}</span>
      </Link>)}</div>
  </section>
}
