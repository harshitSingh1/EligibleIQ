import Link from 'next/link';
import PublicInformationPage from '@/components/PublicInformationPage';
import LegalDocumentLayout, {
  LegalDocumentSeal,
  type LegalSectionItem,
} from '@/components/LegalDocumentLayout';
import styles from '@/components/LegalDocumentLayout.module.css';
import { PRIVACY_DOCUMENT_META } from '@/lib/legal/legal-governance';

export const metadata = {
  title: 'Privacy information | EligibleIQ',
  description:
    'Provisional technical privacy disclosures covering EligibleIQ data categories, private vs. public records, service providers, and self-service privacy controls.',
  robots: {
    index: false,
    follow: true,
  },
};

const PRIVACY_SECTIONS: LegalSectionItem[] = [
  {
    id: 'information-processed',
    title: 'Information processed across the platform',
    plainLanguageSummary:
      'EligibleIQ stores the account, profile, qualification, tracking, notification, organization, and support data needed to run discovery and eligibility matching, plus minimal technical analytics and security logs.',
    content: (
      <>
        <p>
          Depending on how you interact with EligibleIQ as a guest visitor, verified
          student account holder, or organization member, the platform processes the
          following categories of information:
        </p>
        <ul>
          <li>
            <strong>Account creation and authentication information:</strong> User
            identifier, email address, verification status, display name, authentication
            method (Google sign-in or email verification), and session tokens managed
            through our authentication infrastructure.
          </li>
          <li>
            <strong>Student profile and Eligibility Passport data:</strong> Academic
            stage, degree, specialization or branch, graduation batch, academic score or
            CGPA inputs, skills, and workspace preferences that you choose to save.
          </li>
          <li>
            <strong>Self-reported qualifications and examination information:</strong>{' '}
            Competitive or academic examinations, target papers, qualification years, and
            self-reported score details entered to evaluate opportunity and career pathway
            matches.
          </li>
          <li>
            <strong>Saved opportunities and application tracking:</strong> Bookmarked
            listings, custom collections, application pipeline stages, personal checklist
            notes, reminder dates, and deleted-application sync tombstones.
          </li>
          <li>
            <strong>Notification preferences:</strong> Channel preferences, deadline
            reminder lead times, quiet hours, and notification read-state records.
          </li>
          <li>
            <strong>Organization account and membership information:</strong> Organization
            profile details, official domain verification records, representative authority
            statements, uploaded verification files where applicable, membership roles,
            and submitted opportunity or campaign drafts.
          </li>
          <li>
            <strong>First-party analytics and security records:</strong> Privacy-preserving
            discovery and engagement counters (such as opportunity impressions, saves, and
            outbound click counts) alongside immutable administrative audit logs and rate-limit
            protections.
          </li>
          <li>
            <strong>Support requests:</strong> Support ticket category, subject, message,
            optional opportunity reference ID, requester identity (derived from your
            verified session if signed in, or your provided contact email for guest
            inquiries), and conversation updates stored in the support ticket system.
          </li>
          <li>
            <strong>External opportunity and application links:</strong> Outbound visits
            when you open an organizer notice or external application portal.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'purposes-of-processing',
    title: 'Purposes for which each category is used',
    plainLanguageSummary:
      'Your profile and exam data power eligibility matching and reminders; organization data supports verification and public listings; analytics and audit logs protect platform integrity without selling or profiling for ads.',
    content: (
      <>
        <p>
          EligibleIQ processes recorded information strictly to operate and safeguard the
          platform workflows you use:
        </p>
        <table className={styles.dataTable}>
          <caption className="sr-only">
            Data categories and operational purposes on EligibleIQ
          </caption>
          <thead>
            <tr>
              <th scope="col">Data category</th>
              <th scope="col">Primary operational purpose</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Account &amp; authentication records</td>
              <td>
                Verify identity, enforce cross-account isolation, protect administrative
                role access, and maintain signed-in sessions.
              </td>
            </tr>
            <tr>
              <td>Eligibility Passport &amp; exam qualifications</td>
              <td>
                Compare your recorded stage, degree, academic thresholds, and exam history
                against published opportunity criteria and career pathways.
              </td>
            </tr>
            <tr>
              <td>Saved items, tracker &amp; reminders</td>
              <td>
                Sync your personal deadlines, notes, and application stages across sessions
                and trigger configured deadline alerts.
              </td>
            </tr>
            <tr>
              <td>Organization profiles &amp; submissions</td>
              <td>
                Evaluate organizer authenticity, moderate proposed opportunities and
                campaigns, and publish verified listings.
              </td>
            </tr>
            <tr>
              <td>First-party analytics</td>
              <td>
                Measure aggregated discovery gaps and catalogue engagement while stripping
                direct student identifiers (email, UID, CGPA, IP, and personal notes) and
                suppressing cohorts below the k-anonymity threshold.
              </td>
            </tr>
            <tr>
              <td>Security &amp; administrative audit logs</td>
              <td>
                Detect abuse, enforce rate limits, and preserve accountable history of
                moderation, settings, and role decisions.
              </td>
            </tr>
            <tr>
              <td>Support requests</td>
              <td>
                Respond to user questions, investigate technical or privacy inquiries, and
                keep a verifiable history of ticket status and replies.
              </td>
            </tr>
          </tbody>
        </table>
      </>
    ),
  },
  {
    id: 'private-vs-public',
    title: 'Private records vs. intentionally published information',
    plainLanguageSummary:
      'Your Passport, saved listings, personal notes, support tickets, and internal staff notes stay private. Only vetted organization details and approved opportunity listings are published publicly.',
    content: (
      <>
        <p>
          EligibleIQ enforces a clear boundary between private user records and public
          catalogue content:
        </p>
        <ul>
          <li>
            <strong>Private student workspaces:</strong> Eligibility Passport fields, exam
            scores, saved opportunities, application tracker stages, personal notes,
            reminders, and account settings are private to your verified user account and
            are never exposed as public student profiles or shared with organizers when
            you bookmark a listing.
          </li>
          <li>
            <strong>Support tickets and internal staff notes:</strong> Support tickets are
            accessible only to the verified account holder who submitted them (or authorized
            support administrators). Staff triage notes attached to a ticket are stored in
            an isolated administrative collection and are never visible to students, guests,
            or third parties.
          </li>
          <li>
            <strong>Intentionally published organization information:</strong> Verified
            organization names, public descriptions, official website links, and approved
            opportunities or recurring programs are intentionally published in the public
            discovery catalogue after moderation. Private verification evidence submitted by
            organizations remains restricted to authorized reviewers.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'service-providers',
    title: 'Infrastructure and external service providers',
    plainLanguageSummary:
      'EligibleIQ runs on Firebase and Supabase authentication/database infrastructure, uses optional email or push delivery only when configured, and operates no third-party ad networks.',
    content: (
      <>
        <p>
          EligibleIQ relies on specific technical infrastructure providers to authenticate
          users, persist records, measure visits, and optionally deliver notifications:
        </p>
        <ul>
          <li>
            <strong>Vercel Web Analytics:</strong> We use cookie-free traffic statistics to
            estimate visitor counts, page views and referral sources and understand device and
            country trends. Page labels exclude search terms, account IDs and URL parameters.
            We skip admin and authentication pages and respect browser Do Not Track and
            Global Privacy Control signals.
          </li>
          <li>
            <strong>Google Firebase (Authentication &amp; Cloud Firestore):</strong>{' '}
            Stores user workspaces, opportunity catalogues, organization submissions,
            moderation state, support tickets, and administrative audit logs using
            project-level database rules and server-side access enforcement.
          </li>
          <li>
            <strong>Supabase Authentication:</strong> Supports verified email one-time
            code and OAuth authentication flows bridged through server-verified HttpOnly
            session cookies to canonical user accounts.
          </li>
          <li>
            <strong>Optional transactional email &amp; Web Push providers:</strong> Outbound
            email notifications (via Resend or SendGrid) and browser Web Push alerts are
            inactive unless explicitly enabled with server credentials. When unconfigured,
            updates remain in-app only.
          </li>
          <li>
            <strong>External opportunity websites:</strong> When you follow an official
            source link or external application URL, your browser connects directly to the
            third-party organizer website, which applies its own privacy practices and
            tracking rules outside EligibleIQ control.
          </li>
        </ul>
        <p>
          EligibleIQ does not sell personal records or embed third-party behavioral
          advertising networks.
        </p>
      </>
    ),
  },
  {
    id: 'privacy-controls',
    title: 'Your privacy controls and data export',
    plainLanguageSummary:
      'Signed-in users can update Passport fields, adjust notification preferences, and download a structured JSON archive of their personal workspace directly from Account Settings.',
    content: (
      <>
        <p>
          Verified account holders have direct self-service access to privacy and account
          management tools in <Link href="/settings">Account Settings</Link>:
        </p>
        <ul>
          <li>
            <strong>Profile &amp; Eligibility Passport editing:</strong> Update or clear
            academic stage, branch, scores, skills, and exam details at any time.
          </li>
          <li>
            <strong>Notification &amp; visibility controls:</strong> Manage reminder
            timing, quiet hours, and workspace preferences.
          </li>
          <li>
            <strong>Personal data export:</strong> Request an immediate JSON download of
            your profile, workspace settings, tracked applications, deletion tombstones,
            organization memberships, and account deletion status. For security, exports
            explicitly exclude authentication credentials, password hashes, server
            secrets, administrative audit logs, and other users&apos; records.
          </li>
          <li>
            <strong>Privacy assistance:</strong> If you cannot access your account or need
            manual privacy support, submit a <em>Privacy request</em> or{' '}
            <em>Account access</em> ticket in <Link href="/help">Help &amp; contact</Link>.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'account-deletion-lifecycle',
    title: 'Account deletion behavior and lifecycle limitations',
    plainLanguageSummary:
      'Account deletion is staged rather than instant, checks organization ownership safeguards, and is currently held behind a fail-closed release verification gate until full end-to-end purge checks are approved.',
    content: (
      <>
        <p>
          EligibleIQ does not promise instant or unconditional erasure across every system
          record. Understanding how the implemented account deletion lifecycle operates
          prevents misleading expectations:
        </p>
        <ul>
          <li>
            <strong>Current self-service release gate:</strong> Automated self-service
            account deletion requests currently fail closed without deleting account data
            while final end-to-end provider and ownership cleanup verification is pending
            release sign-off.
          </li>
          <li>
            <strong>Staged multi-domain purge &amp; ownership blockers:</strong> When
            active, the deletion workflow executes across separate personal collections
            (profile, tracked applications, saved lists, reminders, notification state,
            and memberships) and records job progress. Deletion is blocked if you are the
            sole remaining Super Admin or the sole Organization Owner of an active
            organization until ownership is transferred or archived.
          </li>
          <li>
            <strong>Immutable security and external records:</strong> Security audit
            trails, anti-abuse logs, and information you submitted directly on external
            organization websites are not automatically wiped by deleting an EligibleIQ
            student workspace.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'policy-status-governance',
    title: 'Policy status and pending owner confirmation',
    plainLanguageSummary:
      'This page is an unapproved provisional disclosure describing current platform behavior. Operator entity details, formal retention timelines, and regulatory compliance claims await owner confirmation.',
    content: (
      <>
        <p>
          This Privacy Information document is maintained at status{' '}
          <strong>{PRIVACY_DOCUMENT_META.statusLabel}</strong> (version{' '}
          <strong>{PRIVACY_DOCUMENT_META.version}</strong>) and is not yet a finalized
          legal notice.
        </p>
        <p>
          Certain mandatory legal details are intentionally withheld from public display
          rather than fabricated while awaiting confirmation from the platform owner:
        </p>
        <ul>
          <li>Registered legal operator name and physical address</li>
          <li>Designated privacy contact or grievance officer identity</li>
          <li>Confirmed retention periods per database collection and backup tier</li>
          <li>
            Formal jurisdictional compliance assessments (EligibleIQ does not claim GDPR,
            Indian DPDP, or other statutory certifications solely because technical privacy
            controls are implemented)
          </li>
        </ul>
        <p>
          No mandatory acceptance prompt is enforced for this provisional version. For
          privacy inquiries regarding your data, open <Link href="/help">Help &amp; contact</Link>.
        </p>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <PublicInformationPage
      path="/privacy"
      kicker="Privacy information"
      title="Your data."
      accent="Documented clearly and honestly."
      intro="An accurate, plain-language overview of how EligibleIQ processes account, Eligibility Passport, examination, tracking, organization, analytics, and support records, and where provisional legal details still await owner sign-off."
      openCanvas
      heroVisual={<LegalDocumentSeal />}
      heroActions={
        <>
          <Link href="/settings" className={styles.heroActionPrimary}>
            Account settings &amp; export
          </Link>
          <Link href="/terms" className={styles.heroActionSecondary}>
            Read Terms of use
          </Link>
          <Link href="/help" className={styles.heroActionSecondary}>
            Submit privacy request
          </Link>
        </>
      }
    >
      <LegalDocumentLayout
        governance={PRIVACY_DOCUMENT_META}
        sections={PRIVACY_SECTIONS}
        crossLinks={[
          { href: '/terms', label: 'Terms of use' },
          { href: '/trust', label: 'Trust & verification' },
          { href: '/help', label: 'Help & contact' },
          { href: '/settings', label: 'Account settings' },
        ]}
      />
    </PublicInformationPage>
  );
}
