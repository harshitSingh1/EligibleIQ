import Link from 'next/link';
import { PROGRAMS } from '@/lib/discovery/program-directory';
import styles from '@/components/career/Directory.module.css';
export const metadata = {title:'Recurring programs | EligibleIQ',description:'Explore established student programs and prepare for future cycles.'};
export default function ProgramsPage(){return <main className={styles.page}><nav><Link href="/">EligibleIQ</Link><Link href="/institutions">Companies & institutions</Link></nav><header><small>Program library</small><h1>Good things <em>come around.</em></h1><p>Explore established programs even between application cycles.</p></header><div className={styles.grid}>{PROGRAMS.map(p=><Link className={styles.card} key={p.slug} href={'/programs/'+p.slug}><small>{p.organization}</small><h2>{p.name}</h2><p>{p.overview}</p><strong>Explore program ↗</strong></Link>)}</div></main>}
