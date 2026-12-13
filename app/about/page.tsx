import Link from 'next/link';
import { ArrowUpRight, Building2 } from 'lucide-react';
import PublicInformationPage from '@/components/PublicInformationPage';
import { AboutJourneyHeroArtwork } from '@/components/AboutArtwork';
import AboutEligibleIQExperience from '@/components/AboutEligibleIQExperience';
import styles from '@/components/AboutEligibleIQExperience.module.css';

export const metadata = {
  title: 'About EligibleIQ | EligibleIQ',
  description:
    'The world beyond placements. Discover earlier, understand eligibility, prepare intelligently and apply on time across verified student opportunities.',
};

export default function Page() {
  return (
    <PublicInformationPage
      path="/about"
      kicker="About EligibleIQ"
      title="The world beyond"
      accent="placements."
      intro="Your career doesn't start in your final year. Neither should your opportunities. EligibleIQ closes the opportunity discovery gap so students can discover earlier, understand eligibility, prepare intelligently and apply on time."
      openCanvas
      heroVisual={<AboutJourneyHeroArtwork />}
      heroActions={
        <>
          <Link href="/?tab=discover" className={styles.primaryBtn}>
            Explore opportunities
            <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
          <Link href="/organizations" className={styles.secondaryBtn}>
            <Building2 size={17} aria-hidden="true" />
            For organizations
          </Link>
        </>
      }
    >
      <AboutEligibleIQExperience />
    </PublicInformationPage>
  );
}
