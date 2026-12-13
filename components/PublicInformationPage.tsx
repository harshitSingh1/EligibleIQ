import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import styles from './PublicInformationPage.module.css';

export const informationLinks = [
  { href: '/about', label: 'About' },
  { href: '/trust', label: 'Trust & verification' },
  { href: '/help', label: 'Help & contact' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/terms', label: 'Terms' },
];

export default function PublicInformationPage({
  path,
  kicker,
  title,
  accent,
  intro,
  openCanvas = false,
  heroVisual,
  heroActions,
  children,
}: {
  path: string;
  kicker: string;
  title: string;
  accent: string;
  intro: string;
  openCanvas?: boolean;
  heroVisual?: React.ReactNode;
  heroActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.shell}>
      <a href="#main-content" className={styles.skip}>
        Skip to content
      </a>
      <header className={styles.header}>
        <Link href="/" aria-label="EligibleIQ home">
          <BrandLogo size="md" showWordmark />
        </Link>
        <div className={styles.actions}>
          <Link href="/?tab=discover" className={styles.headerPrimaryLink}>
            Explore opportunities
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main id="main-content" className={openCanvas ? `${styles.main} ${styles.mainOpen}` : styles.main}>
        <nav aria-label="Information pages" className={styles.nav}>
          {informationLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={path === link.href ? 'page' : undefined}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <section className={openCanvas ? `${styles.hero} ${styles.heroOpen}` : styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.kicker}>{kicker}</p>
            <h1>
              {title}
              <em>{accent}</em>
            </h1>
            <p className={styles.intro}>{intro}</p>
            {heroActions ? <div className={styles.heroActions}>{heroActions}</div> : null}
          </div>
          {heroVisual ? (
            <div className={styles.heroVisualWrap}>{heroVisual}</div>
          ) : (
            <svg viewBox="0 0 280 220" className={styles.art} aria-hidden="true" focusable="false">
              <defs>
                <linearGradient id="info-gradient" x1="0" y1="0" x2="1" y2="1">
                  <stop stopColor="#9D85FF" />
                  <stop offset="1" stopColor="#643CFF" />
                </linearGradient>
              </defs>
              <ellipse cx="140" cy="188" rx="102" ry="14" fill="#643CFF" opacity=".12" />
              <path d="M46 68L139 24 235 68 141 114Z" fill="#E8DFFF" />
              <path d="M46 68V151L141 198V114Z" fill="#9D85FF" />
              <path d="M141 114L235 68V151L141 198Z" fill="url(#info-gradient)" />
              <path d="M91 89L184 45 208 56 114 102Z" fill="#FFC857" />
              <path
                d="M166 134L180 149 209 113"
                stroke="white"
                strokeWidth="9"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
          )}
        </section>
        <div className={openCanvas ? styles.contentOpen : styles.content}>{children}</div>
      </main>
      <footer className={styles.footer}>
        <Link href="/">EligibleIQ</Link>
        <nav aria-label="Information footer">
          {informationLinks.map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
