import PublicSiteFooter from '@/components/PublicSiteFooter';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Menu } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DirectoryHeroVector } from '@/components/career/DirectoryIllustrations';
import ProgramsDirectoryClient from '@/components/career/ProgramsDirectoryClient';
import { selectProgramCycles } from '@/lib/discovery/program-directory';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import { loadPublishedProgramsDirectoryServer } from '@/lib/programs-exams/server';
import styles from '@/components/career/Directory.module.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Program Library | EligibleIQ',
  description:
    'Search established student programs, explore preparation journeys, and inspect verified open cycles without fabricated dates.',
};

export default async function ProgramsPage() {
  const [programs, records] = await Promise.all([
    loadPublishedProgramsDirectoryServer(),
    loadPublishedOpportunityCatalogue({ strictVerifiedOnly: true }).catch(() => null),
  ]);

  const openCycleCounts: Record<string, number> = {};
  for (const program of programs) {
    const catalogueCount = records ? selectProgramCycles(program, records).length : 0;
    const explicitCount = program.explicitCycles?.length || 0;
    openCycleCounts[program.slug] = catalogueCount + explicitCount;
  }

  return (
    <div className={styles.shell} data-surface="programs">
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      

      <main id="main-content" tabIndex={-1} className={styles.main}>
        

        <section className={styles.hero} aria-labelledby="programs-hero-title">
          <div className={styles.heroCopy}>
            <p className={styles.kicker}>
              <span className={styles.kickerDot} aria-hidden="true" />
              Program library
            </p>
            <h1 id="programs-hero-title">
              Good things
              <span className={styles.heroAccent}>come around.</span>
            </h1>
            <p className={styles.heroIntro}>
              Study established student programs even between application windows. Compare
              preparation workflows and jump directly to official portals without guessed dates.
            </p>
            <div className={styles.heroActions}>
              <a className={styles.primary} href="#program-library">
                Browse program guides
                <ArrowRight size={18} aria-hidden="true" />
              </a>
              <Link className={styles.secondary} href="/institutions">
                Companies &amp; institutions
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className={styles.stage} aria-hidden="true">
            <div className={styles.stageVector}>
              <DirectoryHeroVector variant="programs" />
            </div>
            <span className={styles.stageCaption}>Prepare ahead · Never guessed dates</span>
          </div>
        </section>

        <ProgramsDirectoryClient
          programs={programs}
          openCycleCounts={openCycleCounts}
          catalogueUnavailable={records === null}
        />
      </main>

      <PublicSiteFooter />
    </div>
  );
}
