import Link from 'next/link';
import { PROGRAMS } from '@/lib/discovery/program-directory';
import { loadPublicOrganizationsDirectory } from '@/lib/seo/public-organization-server';
import styles from '@/components/career/Directory.module.css';
export const dynamic='force-dynamic';
export const metadata={title:'Companies & institutions | EligibleIQ',description:'Explore student programs and verified organization profiles.'};
export default async function InstitutionsPage(){
 const directory=await loadPublicOrganizationsDirectory();
 const providers=Array.from(new Set(PROGRAMS.map(p=>p.organization))).sort();
 return <main className={styles.page}><nav><Link href="/">EligibleIQ</Link><Link href="/programs">Program library</Link></nav><header><small>Explore organizations</small><h1>Meet the people <em>behind opportunities.</em></h1><p>Discover program providers and verified organization profiles.</p></header><section><h2>Program providers</h2><p>Editorial resource directory, not a list of verified EligibleIQ partners.</p><div className={styles.grid}>{providers.map(name=><article className={styles.card} key={name}><h3>{name}</h3>{PROGRAMS.filter(p=>p.organization===name).map(p=><Link key={p.slug} href={'/programs/'+p.slug}>{p.name} ↗</Link>)}</article>)}</div></section><section><h2>Verified organization profiles</h2>{!directory.available?<p role="status">Organization directory temporarily unavailable.</p>:directory.organizations.length===0?<p role="status">No verified organization profiles are available yet.</p>:<div className={styles.grid}>{directory.organizations.map(o=><Link className={styles.card} key={o.id} href={'/organizations/'+encodeURIComponent(o.slug)}><small>{o.organizationType}</small><h3>{o.displayName}</h3><p>{o.industryDomain}</p><strong>Explore profile ↗</strong></Link>)}</div>}<Link href="/organizations">Organization portal ↗</Link></section></main>;
}
