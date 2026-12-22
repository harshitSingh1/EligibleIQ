import PublicSiteFooter from '@/components/PublicSiteFooter';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Menu } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DirectoryHeroVector } from '@/components/career/DirectoryIllustrations';
import InstitutionsDirectoryClient from '@/components/career/InstitutionsDirectoryClient';
import { getEditorialProviders } from '@/lib/discovery/program-directory';
import { loadPublicOrganizationsDirectory } from '@/lib/seo/public-organization-server';
import styles from '@/components/career/Directory.module.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Companies & Institutions | EligibleIQ',
  description:
    'Search editorial student program providers and verified EligibleIQ organization profiles with a clear partner boundary.',
};

export default async function InstitutionsPage() {
  const directory = await loadPublicOrganizationsDirectory().catch(() => ({
    available: false,
    organizations: [],
    campaigns: [],
  }));
  const providers = getEditorialProviders();

  return (
    <div className={styles.shell} data-surface="institutions">
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      

      <main id="main-content" tabIndex={-1} className={styles.main}>
        

        <section className={styles.hero} aria-labelledby="institutions-hero-title">
          <div className={styles.heroCopy}>
            <p className={styles.kicker}>
              <span className={styles.kickerDot} aria-hidden="true" />
              Companies &amp; institutions
            </p>
            <h1 id="institutions-hero-title">
              Meet the teams
              <span className={styles.heroAccent}>behind opportunities.</span>
            </h1>
            <p className={styles.heroIntro}>
              Search established program providers alongside registered EligibleIQ verified
              organization profiles, with transparent separation between editorial directories and
              verified partners.
            </p>
            <div className={styles.heroActions}>
              <a className={styles.primary} href="#directory-search">
                Search directory
                <ArrowRight size={18} aria-hidden="true" />
              </a>
              <Link className={styles.secondary} href="/programs">
                Explore program library
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className={styles.stage} aria-hidden="true">
            <div className={styles.stageVector}>
              <DirectoryHeroVector variant="institutions" />
            </div>
            <span className={styles.stageCaption}>Editorial providers · Verified partners</span>
          </div>
        </section>

        <InstitutionsDirectoryClient
          providers={providers}
          organizations={directory.organizations}
          organizationsAvailable={directory.available}
        />
      </main>

      <PublicSiteFooter />
    </div>
  );
}
