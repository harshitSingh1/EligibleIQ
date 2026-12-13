import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import styles from './PublicSiteFooter.module.css';

const groups = [
  { title: 'Discover', links: [['Explore opportunities', '/?tab=discover'], ['Career hubs', '/careers/freshers'], ['Program library', '/programs'], ['Collections', '/opportunity-collections']] },
  { title: 'Your journey', links: [['Eligibility Passport', '/?tab=passport'], ['Career pathways', '/career-pathways'], ['Opportunity calendar', '/opportunity-calendar'], ['Application tracker', '/?tab=tracker']] },
  { title: 'EligibleIQ', links: [['About us', '/about'], ['Trust & verification', '/trust'], ['Help & contact', '/help'], ['For organizations', '/organizations']] },
];

export default function PublicSiteFooter() {
  return <footer className={styles.footer}><div className={styles.inner}>
    <div className={styles.grid}>
      <div className={styles.brand}>
        <Link href="/" aria-label="EligibleIQ home"><BrandLogo size="sm" showWordmark /></Link>
        <p className={styles.tagline}>Never find out too late.</p><p className={styles.description}>The world beyond placements.</p>
      </div>
      <nav aria-label="Footer navigation" className={styles.groups}>{groups.map(group => <div key={group.title}><h2>{group.title}</h2><ul>{group.links.map(([label,href]) => <li key={href}><Link href={href} prefetch={false}>{label}</Link></li>)}</ul></div>)}</nav>
    </div>
    <div className={styles.bottom}><span>EligibleIQ · Opportunity discovery &amp; eligibility guidance</span><nav aria-label="Legal information"><Link href="/privacy" prefetch={false}>Privacy</Link><Link href="/terms" prefetch={false}>Terms</Link><Link href="/settings" prefetch={false}>Account settings</Link></nav></div>
  </div></footer>;
}
