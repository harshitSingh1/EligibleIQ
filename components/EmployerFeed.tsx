'use client';
import {vacancyKey,withListingTerms} from '@/lib/passport/listing-terms';
import { useEffect,useState } from 'react';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import {excludedPosting} from '@/lib/catalogue/closed-postings';
import {isOpportunityDeadlineExpired, getOpportunityDeadlineEndMs } from '@/lib/opportunities-data';

export function useEmployerFeed(enabled:boolean, refresh=0) {
  const [unavailable,setUnavailable]=useState(false);
  const [rows,setRows]=useState<OpportunityRecord[]>([]);
  const [loading,setLoading]=useState(true);
  const [now,setNow]=useState(0);
  useEffect(()=>{
    if(!enabled) return;
    let stopped=false;
    let timer:ReturnType<typeof setTimeout>;
    const controller=new AbortController();
    async function read() {
      let delay=30*60_000;
      try {
        let url='/api/v1/employer-feed';
        const next:OpportunityRecord[]=[];
        let pending=false;
        let reset=false;
        for(;;) {
          const res=await fetch(url,{credentials:'omit',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),cache:reset?'reload':'default'});
          if(res.status===409 && !reset) {
            reset=true;next.length=0;url='/api/v1/employer-feed';continue;
          }
          if(!res.ok) throw Error();
          const data=await res.json();
          if(stopped) return;
          if(!Array.isArray(data.rows)) throw Error();
          pending ||= Boolean(data.refreshing);
          next.push(...data.rows);
          if(!data.nextPage) break;
          url='/api/v1/employer-feed?page='+data.nextPage+'&generation='+encodeURIComponent(data.generation);
        }
        setUnavailable(false);
        if(pending) delay=15000;
        if(pending && !next.length) {
          setLoading(false);
          setUnavailable(true);
          return;
        }
        setRows(next);
      } catch {
        if(!stopped)setUnavailable(true);
        delay=5*60_000;
      } finally {
        if(!stopped) {
          setNow(Date.now());
          timer=setTimeout(read,delay);
        }
      }
      if(!stopped) setLoading(false);
    }
    void read();
    const clock=setInterval(()=>setNow(Date.now()),60000);
    return ()=>{stopped=true;controller.abort();clearInterval(clock);clearTimeout(timer)};
  },[enabled,refresh]);
  return {rows,loading,now,unavailable};
}

export function mergeEmployerFeed(catalogue:OpportunityRecord[], feed:OpportunityRecord[], now:number) {
  const used=new Set<string>();
  const output:OpportunityRecord[]=[];
  const current=feed.filter(o=>Date.parse(o.lastChecked)>now-48*3600000);
  const byKey=new Map(current.map(o=>[vacancyKey(o),o]));
  for(const original of [...catalogue,...current]) {
    if(excludedPosting(original)||isOpportunityDeadlineExpired(original,new Date(now||Date.now())))continue;
    const source=vacancyKey(original);
    const update=source && !original.id.startsWith('feed-') ? byKey.get(source) : undefined;
    const originalTerms=withListingTerms(original,update);
    const o=update?{...originalTerms,hiringEmail:update.hiringEmail,noticeExcerpt:update.noticeExcerpt}:originalTerms;
    if((getOpportunityDeadlineEndMs(o.deadline,o.deadlineExactAt)??Infinity)<=now) continue;
    if(update && (getOpportunityDeadlineEndMs(update.deadline,update.deadlineExactAt)??Infinity)<=now) continue;
    const key=[o.organization,o.title,o.location].join('|').toLowerCase().replace(/\s+/g,' ');
    const url=/^feed-(?:direct-|greenhouse-cclfg-)/.test(o.id)?o.id:o.officialUrl.split(/[?#]/)[0].replace(/\/$/,'');
    if(o.id.startsWith('feed-') && (used.has(key)||used.has(url)||(source && used.has(source)))) continue;
    used.add(key); used.add(url); if(source) used.add(source);
    output.push(o);
  }
  return output;
}

const portals = [
  ['AICTE','https://internship.aicte-india.org/'],['Unstop','https://unstop.com/jobs'],
  ['YC startups','https://www.ycombinator.com/jobs'],['Wellfound','https://wellfound.com/jobs'],
  ['LinkedIn','https://www.linkedin.com/jobs/search/?location=India&f_E=1%2C2'],
  ['Naukri','https://www.naukri.com/fresher-jobs'],['Freshersworld','https://www.freshersworld.com/'],
  ['Cutshort','https://cutshort.io/profile/all-jobs'],['Instahyre','https://www.instahyre.com/candidate/opportunities/?matching=true'],
  ['Jobaaj','https://www.jobaaj.com/jobs'],['GoodSpace','https://goodspace.ai/jobs'],
  ['Carrerlift','https://www.carrerlift.in/jobs'],['Rozgar Jobs','https://www.rozgarjobs.in/'],
  ['HireDoor','https://hiredoor.in/'],['JobFound','https://jobfound.org/']
];

export function OtherBoards() {
  return <details className="text-sm">
    <summary className="cursor-pointer font-semibold text-[var(--eiq-primary)]">Explore other job boards</summary>
    <p className="my-2 text-[var(--eiq-muted)]">External listings may require sign-in. Check the employer’s requirements before applying.</p>
    <div className="flex gap-2 flex-wrap">{portals.map(([name,url])=>
      <a key={name} className="border border-[var(--eiq-border)] rounded-xl px-3 py-2" href={url} target="_blank" rel="noopener noreferrer">{name} ↗</a>)}</div>
  </details>;
}
