import Link from 'next/link';
import PublicInformationPage from '@/components/PublicInformationPage';
import { HelpHeroArtwork } from '@/components/HelpArtwork';
import HelpCenterExperience from '@/components/HelpCenterExperience';
import styles from '@/components/HelpCenterExperience.module.css';

export const metadata = {
  title: 'Help & contact | EligibleIQ',
  description:
    'Search self-service answers across discovery, Eligibility Passport, exams, applications, privacy controls, and submit tracked support requests.',
};

export default function HelpPage() {
  return (
    <PublicInformationPage
      path="/help"
      kicker="Help & contact"
      title="Find your way."
      accent="Answers first, direct help when needed."
      intro="Search verified self-service guides across opportunity discovery, Eligibility Passport matching, examination pathways, privacy settings, or submit a tracked support ticket."
      openCanvas
      heroVisual={<HelpHeroArtwork />}
      heroActions={
        <>
          <a href="#faq-answers" className={styles.heroActionPrimary}>
            Browse answers
          </a>
          <a href="#support-request-form" className={styles.heroActionSecondary}>
            Submit a support request
          </a>
          <Link href="/settings" className={styles.heroActionSecondary}>
            Account settings
          </Link>
        </>
      }
    >
      <HelpCenterExperience />
    </PublicInformationPage>
  );
}
