'use client';
import {Suspense,useRef,useEffect} from 'react';
import Link from 'next/link';
import {usePathname,useSearchParams} from 'next/navigation';
import {Menu,X,ChevronDown,Bell} from 'lucide-react';
import GoogleGuestPrompt,{dismissGooglePrompt} from './GoogleGuestPrompt';
import BrandLogo from './BrandLogo';
import {ThemeToggle} from './ThemeToggle';
import {useFirebase} from './FirebaseProvider';
import {calculatePassportCompleteness,normalizeStudentPassport} from '@/lib/passport/passport-engine';
import styles from './SiteNavigation.module.css';

const explore=[
 ['Company Programs','/institutions'],['Career Paths','/career-pathways'],
 ['Tracker','/?tab=tracker'],['Compare','/opportunity-comparison'],
 ['Calendar','/opportunity-calendar'],['For Organizations','/organizations']
];

export default function SiteNavigation(){
 return <Suspense fallback={<div className={styles.space}/> }><Navigation/></Suspense>;
}
function Navigation(){
 const tab=useSearchParams().get("tab");
 const {firebaseUser,authenticatedUserSummary:user,profile,authReady,isAdmin,signOutUser}=useFirebase();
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
 const primary=[['Smart Apply','/smart-apply'],['Get Job ASAP!','/career-quest'],['Community','/community'],['Opportunities','/programs']];
 const more=explore;
 const account=[['Passport · '+pct+'%','/?tab=passport'],['Settings','/settings'],['Help','/help'],...(isAdmin?[['Admin','/admin']]:[])];
 const current=path==='/'&&tab?'/?tab='+tab:path;
 const display=(user?.displayName||(user?.uid===profile.uid&&profile.displayName)||user?.email?.split('@')[0]||'Student').trim();
 const photo=firebaseUser?.uid===user?.uid && firebaseUser?.photoURL?.startsWith('https://')?firebaseUser.photoURL:null;
 const identity=<><span className={styles.avatar}>{display.charAt(0).toUpperCase()}
   {photo&&(
     // eslint-disable-next-line @next/next/no-img-element
     <img src={photo} alt="" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true}}/>
   )}</span><span className={styles.name}>{display}</span></>;
 const links=(items:string[][])=>items.map(([name,url])=><Link className={url==='/career-quest'?styles.quest:undefined} aria-current={(current===url || (url==='/programs' && path.startsWith('/programs/')))?'page':undefined} prefetch={false} key={url} href={url} onClick={close}>{url==='/career-quest'&&<span aria-hidden>↗</span>}{name}</Link>);
 const actions=user?<>{links(account)}<button className={styles.logout} onClick={async()=>{close();dismissGooglePrompt();await signOutUser()}}>Sign out</button></>:authReady?<Link prefetch={false} className={styles.cta} href="/sign-in">Sign in</Link>:null;
 return <div className={styles.space}>
   <header ref={bar} className={styles.bar} data-testid="global-navbar">
    <nav aria-label="Main" onClick={event=>{
      const summary=(event.target as Element).closest('summary');
      if(summary)bar.current?.querySelectorAll('details').forEach(d=>{if(!d.contains(summary))d.open=false});
    }}>
      <Link prefetch={false} href="/" aria-label="EligibleIQ - Return to Homepage"><BrandLogo size="sm" showWordmark /></Link>
      <div className={styles.desktop}><details><summary aria-current={more.some(([,url])=>current===url)?'page':undefined}>Explore <ChevronDown size={15}/></summary><div>{links(more)}</div></details>{links(primary)}</div>
      <div className={styles.end}>
       {path==='/'||path==='/smart-apply'||path==='/settings'?<div className="flex" id="eligibleiq-notifications"/>:<>{user&&<Link prefetch={false} href="/?tab=dashboard&notifications=1" aria-label="Notifications"><Bell size={17}/></Link>}</>}
       <ThemeToggle/>
       <div className={styles.desktop}>{user?<details><summary>{identity} <ChevronDown size={15}/></summary><div>{actions}</div></details>:actions}</div>
       <button className={styles.hamburger} aria-label="Open navigation" aria-haspopup="dialog" onClick={()=>drawer.current?.showModal()}><Menu/></button>
      </div>
    </nav>
    <dialog ref={drawer} className={styles.drawer} aria-label="Navigation" onClick={e=>{if(e.target===drawer.current)close()}}>
     <div><button aria-label="Close navigation" onClick={close}><X/></button>{user&&<div className={styles.who}>{identity}</div>}<details><summary>Explore <ChevronDown size={15}/></summary><div>{links(more)}</div></details><hr/>{links(primary)}<hr/>{actions}</div>
    </dialog>
   </header>
   {authReady&&!user&&!firebaseUser&&!path.startsWith('/auth')&&<GoogleGuestPrompt/>}
 </div>
}
