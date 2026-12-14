import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import styles from './PublicSiteFooter.module.css';

interface FooterGroup {
  title: string;
  links: readonly (readonly [label: string, href: string])[];
}

const FOOTER_GROUPS: readonly FooterGroup[] = [
  {
    title: 'Discovery',
    links: [
      ['Explore opportunities', '/?tab=discover'],
      ['Career hubs', '/careers/freshers'],
      ['Program library', '/programs'],
      ['Institutions', '/institutions'],
    ],
  },
  {
    title: 'Tools',
    links: [
      ['Career pathways', '/career-pathways'],
      ['Eligibility Explorer', '/eligibility-explorer'],
      ['Collections', '/opportunity-collections'],
      ['Compare openings', '/opportunity-comparison'],
    ],
  },
  {
    title: 'Your journey',
    links: [
      ['Eligibility Passport', '/?tab=passport'],
      ['Application tracker', '/?tab=tracker'],
      ['Saved bookmarks', '/?tab=saved'],
      ['Opportunity calendar', '/opportunity-calendar'],
    ],
  },
  {
    title: 'EligibleIQ',
    links: [
      ['About EligibleIQ', '/about'],
      ['Trust & verification', '/trust'],
      ['Help & contact', '/help'],
      ['For organizations', '/organizations'],
    ],
  },
];

export default function PublicSiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.grid}>
          <div className={styles.brand}>
            <Link href="/" aria-label="EligibleIQ home" className={styles.brandLink}>
              <BrandLogo size="sm" showWordmark />
            </Link>
            <p className={styles.tagline}>Never find out too late.</p>
            <p className={styles.description}>
              The world beyond placements. Discover verified opportunities early and check
              eligibility clearly.
            </p>
            <span className={styles.accentRule} aria-hidden="true" />
          </div>

          <nav aria-label="Footer navigation" className={styles.groups}>
            {FOOTER_GROUPS.map((group) => (
              <div key={group.title} className={styles.group}>
                <h2 className={styles.groupTitle}>{group.title}</h2>
                <ul className={styles.linkList}>
                  {group.links.map(([label, href]) => (
                    <li key={href}>
                      <Link href={href} prefetch={false} className={styles.navLink}>
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className={styles.bottom}>
          <span className={styles.descriptor}>
            EligibleIQ · Student opportunity discovery &amp; eligibility guidance
          </span>
          <nav aria-label="Legal and account settings" className={styles.bottomLinks}>
            <Link href="/privacy" prefetch={false}>
              Privacy
            </Link>
            <Link href="/terms" prefetch={false}>
              Terms
            </Link>
            <Link href="/settings" prefetch={false}>
              Account settings
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
