'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, GraduationCap } from 'lucide-react';
import { PATHWAY_GROUPS, PATHWAY_DEGREES, pathwayOptions } from '@/lib/discovery/student-pathways';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import styles from './StudentTools.module.css';
export default function PathwayExplorer({records,unavailable}:{records:OpportunityRecord[];unavailable:boolean}){
 const [degree,setDegree]=useState('');
 const [group,setGroup]=useState('all');
 const options=pathwayOptions(group,records,degree);
 return <main className={styles.page}><nav><Link href="/">EligibleIQ</Link><Link href="/eligibility-explorer">Check eligibility ↗</Link></nav><header><small>Career pathways</small><h1>One degree. <em>Many futures.</em></h1><p>Explore routes, then check the actual requirements.</p></header><div className={styles.controls}><label>Your qualification<select value={degree} onChange={e=>setDegree(e.target.value)}><option value="">All degrees</option>{PATHWAY_DEGREES.map(d=><option key={d}>{d}</option>)}</select></label><div role="group" aria-label="Career interest" className={styles.chips}>{[{id:'all',label:'All paths'},...PATHWAY_GROUPS].map(g=><button type="button" key={g.id} aria-pressed={group===g.id} onClick={()=>setGroup(g.id)}>{g.label}</button>)}</div></div><div className={styles.map}><div className={styles.origin}><GraduationCap size={32}/><strong>{degree||'Your future'}</strong><small>Explore, not eligibility confirmation</small></div><div className={styles.connector} aria-hidden="true"/><div className={styles.nodes}>{options.map(o=><Link className={styles.node} href={'/careers/'+o.id} key={o.id}><h2>{o.title}</h2><p>{o.intro}</p><span>{unavailable?'Catalogue unavailable':o.count+' verified openings'+(degree?' with exact degree label':'')} <ArrowUpRight size={17}/></span></Link>)}</div></div><p className={styles.note}>Paths are possibilities to investigate, not a guarantee of eligibility. Degree counts use exact published labels and may omit equivalent qualifications.</p></main>;
}
