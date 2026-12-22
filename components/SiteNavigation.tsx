'use client';
import {useRef,useEffect} from 'react';
import {usePathname} from 'next/navigation';
import {Menu,X,ChevronDown,Bell,Search} from 'lucide-react';
import BrandLogo from './BrandLogo';
import {ThemeToggle} from './ThemeToggle';
import {useFirebase} from './FirebaseProvider';
import {calculatePassportCompleteness,normalizeStudentPassport} from '@/lib/passport/passport-engine';
import styles from './SiteNavigation.module.css';

const explore=[
 ['Opportunities','/?tab=discover'],['Career paths','/career-pathways'],['Fresher jobs','/careers/freshers'],
 ['Programs','/programs'],['Institutions','/institutions'],['Collections','/opportunity-collections'],
 ['Compare','/opportunity-comparison'],['Eligibility explorer','/eligibility-explorer'],
 ['Calendar','/opportunity-calendar'],['For organizations','/organizations']
];

export default function SiteNavigation(){
 const {authenticatedUserSummary:user,profile,authReady,isAdmin,signOutUser}=useFirebase();
 const path=usePathname();
 const drawer=useRef<HTMLDialogElement>(null);
 const bar=useRef<HTMLElement>(null);
 function close(){
   drawer.current?.close();
   bar.current?.querySelectorAll('details').forEach(d=>d.open=false);
 }
 useEffect(()=>{
   close();
   const outside=(event:PointerEvent)=>{if(!bar.current?.contains(event.target as Node))close()};
   const key=(event:KeyboardEvent)=>{if(event.key==='Escape')close()};
   document.addEventListener('pointerdown',outside);
   document.addEventListener('keydown',key);
   window.addEventListener('resize',close);
   return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key);window.removeEventListener('resize',close)};
 },[path,user?.uid]);
 if(path==='/sign-in'||path==='/sign-up'||path.startsWith('/admin'))return null;
 const pct=user && user.uid===profile.uid?calculatePassportCompleteness(normalizeStudentPassport(profile)).overallPercentage:0;
 const primary=user?[['Dashboard','/?tab=dashboard'],['Matches','/?tab=matches'],['Tracker','/?tab=tracker'],['Passport · '+pct+'%','/?tab=passport']]:
 [['Passport','/?tab=passport'],['For organizations','/organizations']];
 const more=user?explore:explore.slice(0,-1);
 const account=[['Saved','/?tab=saved'],['Settings','/settings'],['Help','/help'],...(isAdmin?[['Admin','/admin']]:[])];
 const links=(items:string[][])=>items.map(([name,url])=><a key={url} href={url} onClick={close}>{name}</a>);
 const actions=user?<>{links(account)}<button onClick={async()=>{close();await signOutUser()}}>Sign out</button></>:authReady?<><a href="/sign-in">Sign in</a><a className={styles.cta} href="/sign-up">Sign up</a></>:null;
 return <div className={styles.space}>
   <header ref={bar} className={styles.bar} data-testid="global-navbar">
    <nav aria-label="Main" onClick={event=>{
      const summary=(event.target as Element).closest('summary');
      if(summary)bar.current?.querySelectorAll('details').forEach(d=>{if(!d.contains(summary))d.open=false});
    }}>
      <a href="/" aria-label="EligibleIQ - Return to Homepage"><BrandLogo size="sm" showWordmark /></a>
      <div className={styles.desktop}><details><summary>Explore <ChevronDown size={15}/></summary><div>{links(more)}</div></details>{links(primary)}</div>
      <div className={styles.end}>
       {path==='/'||path==='/settings'?<div className="flex" id="eligibleiq-notifications"/>:<><a href="/?search=1" aria-label="Search opportunities"><Search size={18}/></a>{user&&<a href="/?tab=dashboard&notifications=1" aria-label="Notifications"><Bell size={17}/></a>}</>}
       <ThemeToggle/>
       <div className={styles.desktop}>{user?<details><summary>Profile <ChevronDown size={15}/></summary><div>{actions}</div></details>:actions}</div>
       <button className={styles.hamburger} aria-label="Open navigation" aria-haspopup="dialog" onClick={()=>drawer.current?.showModal()}><Menu/></button>
      </div>
    </nav>
    <dialog ref={drawer} className={styles.drawer} aria-label="Navigation" onClick={e=>{if(e.target===drawer.current)close()}}>
     <div><button aria-label="Close navigation" onClick={close}><X/></button>{links(primary)}<hr/>{links(more)}<hr/>{actions}</div>
    </dialog>
   </header>
 </div>
}
