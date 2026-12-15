import Link from 'next/link';
import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import PublicInformationPage from '@/components/PublicInformationPage';
import { TrustHeroArtwork } from '@/components/TrustArtwork';
import TrustTransparencyCenter, {
  type PublicSanitizedExample,
  type PublicTrustIndicators,
} from '@/components/TrustTransparencyCenter';
import {
  hasRecordedVerificationEvidence,
  isValidIsoTimestamp,
} from '@/lib/catalogue/records';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import { getVerificationStatusLabel } from '@/lib/admin/opportunity-studio';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import styles from '@/components/TrustTransparencyCenter.module.css';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Trust & verification | EligibleIQ',
  description:
    'Inspect how EligibleIQ discovers, checks, moderates, and monitors student opportunities, what verification statuses establish, and how to verify notices independently.',
};

function formatTimestampUtc(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function buildEligibilitySummary(record: OpportunityRecord): string {
  const parts: string[] = [];
  if (record.eligibleStages.length > 0) {
    parts.push(`Stages: ${record.eligibleStages.slice(0, 3).join(', ')}`);
  }
  if (record.eligibleDegrees.length > 0) {
    parts.push(`Degrees: ${record.eligibleDegrees.slice(0, 3).join(', ')}`);
  }
  if (record.eligibleBatches.length > 0) {
    parts.push(`Batches: ${record.eligibleBatches.slice(0, 4).join(', ')}`);
  }
  if (record.ambiguousEligibilityNote) {
    parts.push(`Note: ${record.ambiguousEligibilityNote}`);
  }
  return parts.length > 0
    ? parts.join('. ')
    : 'Review structured stage, degree, batch, and official organizer criteria before applying.';
}

function extractSafeHostname(urlValue: string): string {
  try {
    return new URL(urlValue).hostname;
  } catch {
    return 'official-source';
  }
}

export default async function Page() {
  let publicIndicators: PublicTrustIndicators | null = null;
  let sanitizedExample: PublicSanitizedExample | null = null;

  try {
    const records = await loadPublishedOpportunityCatalogue({
      strictVerifiedOnly: true,
      excludeExpired: true,
    });
    if (records.length > 0) {
      const nowDate = new Date();
      const nowMs = nowDate.getTime();
      const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

      publicIndicators = {
        computedAtIso: nowDate.toISOString(),
        computedAtLabel: formatTimestampUtc(nowDate.toISOString()),
        livePublishedCount: records.length,
        officiallyVerifiedCount: records.filter(
          (r) => r.verificationStatus === 'officially_verified'
        ).length,
        verifiedThirdPartyCount: records.filter(
          (r) => r.verificationStatus === 'verified_third_party'
        ).length,
        verifiedWithin30DaysCount: records.filter((r) => {
          if (!isValidIsoTimestamp(r.lastVerifiedAt)) return false;
          const verifiedMs = Date.parse(r.lastVerifiedAt as string);
          return verifiedMs <= nowMs && nowMs - verifiedMs <= thirtyDaysMs;
        }).length,
        announcedOrExtendedDeadlineCount: records.filter(
          (r) =>
            r.deadlineType === 'Officially announced' ||
            r.deadlineType === 'Extended'
        ).length,
        rollingDeadlineCount: records.filter(
          (r) => r.deadlineType === 'Rolling applications'
        ).length,
      };

      const verifiedCandidates = records.filter((r) =>
        hasRecordedVerificationEvidence(r)
      );
      const preferred =
        verifiedCandidates.find(
          (r) => r.verificationStatus === 'officially_verified'
        ) ?? verifiedCandidates[0];

      if (preferred) {
        sanitizedExample = {
          id: preferred.id,
          slug: preferred.slug,
          title: preferred.title,
          organization: preferred.organization,
          sourceName: preferred.sourceName,
          sourceType: preferred.sourceType,
          verificationStatusLabel: getVerificationStatusLabel(
            preferred.verificationStatus
          ),
          lastVerifiedLabel: preferred.lastVerifiedAt
            ? formatTimestampUtc(preferred.lastVerifiedAt)
            : preferred.lastChecked,
          deadline: preferred.deadline,
          deadlineType: preferred.deadlineType,
          compensation: preferred.compensation,
          applicationFee: preferred.applicationFee,
          assessmentDate: preferred.assessmentDate,
          eligibilitySummary: buildEligibilitySummary(preferred),
          officialDomain: extractSafeHostname(preferred.officialUrl),
        };
      }
    }
  } catch {
    publicIndicators = null;
    sanitizedExample = null;
  }

  return (
    <PublicInformationPage
      path="/trust"
      kicker="Trust & verification"
      title="Evidence first."
      accent="Always."
      intro="Understand how EligibleIQ discovers, inspects, verifies, and monitors opportunities, what each verification status actually establishes, and what to double-check before applying."
      openCanvas
      heroVisual={<TrustHeroArtwork />}
      heroActions={
        <>
          <Link href="/?tab=discover" className={styles.primaryBtn}>
            Explore verified catalogue
            <ArrowUpRight size={18} aria-hidden="true" />
          </Link>
          <a href="#verification-statuses" className={styles.secondaryBtn}>
            <ShieldCheck size={17} aria-hidden="true" />
            Read status guide
          </a>
        </>
      }
    >
      <TrustTransparencyCenter
        publicIndicators={publicIndicators}
        sanitizedExample={sanitizedExample}
      />
    </PublicInformationPage>
  );
}
