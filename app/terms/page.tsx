import Link from 'next/link';
import PublicInformationPage from '@/components/PublicInformationPage';
import LegalDocumentLayout, {
  LegalDocumentSeal,
  type LegalSectionItem,
} from '@/components/LegalDocumentLayout';
import styles from '@/components/LegalDocumentLayout.module.css';
import { TERMS_DOCUMENT_META } from '@/lib/legal/legal-governance';

export const metadata = {
  title: 'Terms information | EligibleIQ',
  description:
    'Provisional terms of use explaining EligibleIQ platform scope, official notice precedence, user and organization responsibilities, and disabled monetization status.',
  robots: {
    index: false,
    follow: true,
  },
};

const TERMS_SECTIONS: LegalSectionItem[] = [
  {
    id: 'platform-scope',
    title: 'Scope of EligibleIQ',
    plainLanguageSummary:
      'EligibleIQ helps you discover opportunities, compare eligibility criteria, map exam pathways, and organize deadlines. It is not an employer, scholarship body, university, or examination authority.',
    content: (
      <>
        <p>
          EligibleIQ provides structured opportunity discovery, Eligibility Passport
          comparison guidance, examination and career pathway mapping, deadline calendars,
          and personal application tracking tools for students and early-career applicants.
        </p>
        <p>
          EligibleIQ is an informational discovery and organization platform. It does not
          act as an employer, grantmaker, academic institution, examination board, or
          recruiting agent on behalf of listed organizations.
        </p>
      </>
    ),
  },
  {
    id: 'no-guarantees-official-precedence',
    title: 'No guarantees and precedence of official notices',
    plainLanguageSummary:
      'EligibleIQ never guarantees selection, employment, funding, admission, or exam results. Always verify final rules and deadlines directly on the host organizer official notice.',
    content: (
      <>
        <p>
          Use of EligibleIQ and its eligibility comparison tools is subject to the following
          limitations:
        </p>
        <ul>
          <li>
            <strong>No guaranteed outcomes:</strong> EligibleIQ does not guarantee
            eligibility determination, shortlisting, admission, employment, internship
            placement, grant or fellowship funding, or examination success.
          </li>
          <li>
            <strong>Official organizer notices govern:</strong> Host organizations control
            their own eligibility criteria, assessment dates, fees, application workflows,
            closures, and selection decisions. Whenever an EligibleIQ summary differs from
            an official organizer notice, the official notice takes precedence.
          </li>
          <li>
            <strong>Incomplete or evolving criteria:</strong> Some opportunity notices
            omit specific thresholds or revise deadlines after publication. Historical
            recurring program cycles documented in the directory do not establish that a
            future cycle is open or unchanged.
          </li>
          <li>
            <strong>Verification labels have defined boundaries:</strong> As detailed in{' '}
            <Link href="/trust">Trust &amp; verification</Link>, source and verification
            statuses record documented checks at a point in time and do not guarantee
            every future change or independent organizer action.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'account-responsibilities',
    title: 'Account and Eligibility Passport responsibilities',
    plainLanguageSummary:
      'Keep your sign-in credentials secure, enter accurate profile and qualification details if you want useful matches, and remember that tracking an item does not submit an application.',
    content: (
      <>
        <ul>
          <li>
            <strong>Accurate profile inputs:</strong> Eligibility comparison results depend
            on the accuracy of the academic stage, degree, score, and examination details
            you enter. You remain solely responsible for confirming you satisfy official
            eligibility rules before applying externally.
          </li>
          <li>
            <strong>Account security:</strong> You are responsible for safeguarding access
            to your authentication method and signed-in sessions. Never share passwords,
            one-time codes, private identity documents, or payment credentials through
            reports or support forms.
          </li>
          <li>
            <strong>Tracking is not applying:</strong> Bookmarking an opportunity, adding
            checklist notes, or updating stages in the Application Tracker does not submit
            an application to any organization.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'prohibited-abuse',
    title: 'Prohibited conduct and technical misuse',
    plainLanguageSummary:
      'Use EligibleIQ fairly. Do not submit fake listings, manipulate verification, scrape aggressively, bypass authentication, or misuse support and reporting tools.',
    content: (
      <>
        <p>When accessing or interacting with EligibleIQ, you agree not to:</p>
        <ul>
          <li>
            Submit false, misleading, deceptive, fraudulent, or unauthorized listings,
            organization claims, or listing issue reports.
          </li>
          <li>
            Attempt to bypass authentication, role-based access controls, rate limits,
            server validation, or private data boundaries.
          </li>
          <li>
            Use automated bots or scraping tools to overload endpoints, harvest user
            information, or republish platform directories without authorization.
          </li>
          <li>
            Upload malicious payloads, unsolicited spam, or sensitive credentials into
            search inputs, forms, or support tickets.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'organization-publishing',
    title: 'Organization accounts and publishing responsibilities',
    plainLanguageSummary:
      'Organizations must accurately represent their identity and keep opportunity details truthful and current. Platform moderation checks do not replace organizer legal accountability.',
    content: (
      <>
        <p>
          Authorized representatives registering in the{' '}
          <Link href="/organizations">Organization Portal</Link> or submitting opportunity
          and campaign proposals remain fully responsible for:
        </p>
        <ul>
          <li>
            Holding legitimate authority to represent the named organization and verifying
            official domain alignment where requested.
          </li>
          <li>
            Ensuring opportunity descriptions, deadlines, eligibility thresholds, fee
            disclosures, stipends, and external application URLs are accurate, lawful, and
            non-deceptive.
          </li>
          <li>
            Updating or withdrawing listings promptly if dates, requirements, or closure
            statuses change after submission.
          </li>
        </ul>
        <p>
          EligibleIQ may reject, request changes on, expire, or archive any organization
          listing or suspend organization privileges where accuracy or safety concerns arise.
        </p>
      </>
    ),
  },
  {
    id: 'third-party-links-ip',
    title: 'External links and intellectual property considerations',
    plainLanguageSummary:
      'Official application portals belong to their respective organizers. EligibleIQ platform code and structure remain EligibleIQ property while organizer trademarks belong to their owners.',
    content: (
      <>
        <ul>
          <li>
            <strong>Third-party websites:</strong> External links connect you to websites
            operated by third-party institutions, agencies, and companies. EligibleIQ is
            not responsible for the availability, security, fees, terms, or privacy
            practices of external portals.
          </li>
          <li>
            <strong>Third-party marks and notices:</strong> Organization names, program
            titles, examination identifiers, and linked official notices remain the
            property of their respective owners and are referenced for informational
            identification.
          </li>
          <li>
            <strong>User and organizer submissions:</strong> By submitting listing reports,
            feedback, support tickets, or organization opportunity proposals, you confirm
            you have the right to share that information for platform review and display
            where intended for publication.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'commercial-status',
    title: 'Commercial features, fees, and monetization status',
    plainLanguageSummary:
      'Paid plans, sponsorships, ads, and payment processing are locked disabled on EligibleIQ right now, so no paid subscription or refund terms apply.',
    content: (
      <>
        <p>
          Paid student tiers, paid organization packages, ad placements, and payment
          checkout flows are currently disabled across the platform by enforced
          configuration safeguards.
        </p>
        <p>
          Because EligibleIQ does not collect subscription fees or process payments on the
          platform, no paid billing, renewal, or refund terms apply under this provisional
          document. Any future introduction of paid services would require separate,
          explicitly published and owner-approved terms prior to activation.
        </p>
      </>
    ),
  },
  {
    id: 'terms-governance-status',
    title: 'Provisional status and pending legal completion',
    plainLanguageSummary:
      'These Terms are an unapproved informational overview. Binding legal entity identity, governing law, dispute resolution, and effective dates require platform owner sign-off.',
    content: (
      <>
        <p>
          This document is published at status{' '}
          <strong>{TERMS_DOCUMENT_META.statusLabel}</strong> (version{' '}
          <strong>{TERMS_DOCUMENT_META.version}</strong>). It explains platform boundaries
          and expected conduct while formal legal terms await review and confirmation by
          the platform owner.
        </p>
        <p>
          Legal operator entity identity, registered address, governing law, dispute
          resolution venue, and formal effective date are intentionally withheld until
          verified by the owner rather than displayed as fabricated placeholder values.
          Mandatory acceptance of these provisional terms is not enforced.
        </p>
        <p>
          If you have questions about how the platform works or wish to report inaccurate
          information, visit <Link href="/help">Help &amp; contact</Link> or inspect{' '}
          <Link href="/privacy">Privacy information</Link>.
        </p>
      </>
    ),
  },
];

export default function TermsPage() {
  return (
    <PublicInformationPage
      path="/terms"
      kicker="Terms information"
      title="Explore responsibly."
      accent="Verify with official notices."
      intro="Clear, plain-language service boundaries covering opportunity discovery, non-guarantee limits, account and organization responsibilities, external application portals, and disabled commercial status."
      openCanvas
      heroVisual={<LegalDocumentSeal />}
      heroActions={
        <>
          <Link href="/privacy" className={styles.heroActionPrimary}>
            Read Privacy information
          </Link>
          <Link href="/trust" className={styles.heroActionSecondary}>
            Trust &amp; verification
          </Link>
          <Link href="/help" className={styles.heroActionSecondary}>
            Help &amp; contact
          </Link>
        </>
      }
    >
      <LegalDocumentLayout
        governance={TERMS_DOCUMENT_META}
        sections={TERMS_SECTIONS}
        crossLinks={[
          { href: '/privacy', label: 'Privacy information' },
          { href: '/trust', label: 'Trust & verification' },
          { href: '/help', label: 'Help & contact' },
          { href: '/settings', label: 'Account settings' },
        ]}
      />
    </PublicInformationPage>
  );
}
