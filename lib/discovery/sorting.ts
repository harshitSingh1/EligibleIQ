import {
  EvaluatedDiscoveryItem,
  DiscoverySortOption,
} from '@/lib/discovery/discovery-types';

/**
 * Parses an IST timestamp string like "2026-11-01 10:20 IST" or "2026-11-01 Verified"
 * into a comparable epoch number. Returns 0 if missing or unparseable.
 */
export function parseVerificationTimestampScore(
  lastVerifiedAt?: string,
  lastChecked?: string
): number {
  const raw = (lastVerifiedAt || lastChecked || '').trim();
  if (!raw) return 0;

  const dateTimeMatch = raw.match(
    /\b(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/
  );
  if (dateTimeMatch) {
    const datePart = dateTimeMatch[1];
    const timePart = dateTimeMatch[2] || '00:00';
    const parsed = new Date(`${datePart}T${timePart}:00+05:30`).getTime();
    if (!Number.isNaN(parsed)) return parsed;
  }

  return 0;
}

function getEligibilityRank(
  status: EvaluatedDiscoveryItem['eligibility']['status']
): number {
  if (status === 'Eligible') return 0;
  if (status === 'Potential match / Needs confirmation') return 1;
  return 2;
}

/**
 * Deterministically sorts evaluated discovery items.
 * Rules enforced (Section 6):
 * - Closed/expired records never appear ahead of active opportunities in upcoming-deadline sort.
 * - Unknown deadlines are never treated as imminent deadlines.
 * - Rolling applications are ordered distinctly after fixed upcoming deadlines and before unknown/closed deadlines.
 * - Missing compensation is never treated as zero ahead of known numerical values; records without numerical compensation appear after numerically ranked records.
 * - Stable tie-breaking via opp.id ensures identical scores never reorder between renders.
 */
export function sortDiscoveryItems(
  items: EvaluatedDiscoveryItem[],
  sortBy: DiscoverySortOption
): EvaluatedDiscoveryItem[] {
  return [...items].sort((a, b) => {
    const aClosed =
      a.deadlineMetrics.isExpired ||
      a.opp.deadlineType === 'Closed' ||
      a.opp.lifecycleState === 'closed' ||
      a.opp.lifecycleState === 'expired';
    const bClosed =
      b.deadlineMetrics.isExpired ||
      b.opp.deadlineType === 'Closed' ||
      b.opp.lifecycleState === 'closed' ||
      b.opp.lifecycleState === 'expired';

    // 1. Deadline Soonest
    if (sortBy === 'deadline_soonest') {
      // Bucket 0: Active confirmed fixed deadline
      // Bucket 1: Rolling applications
      // Bucket 2: Unknown / Historically estimated deadline
      // Bucket 3: Closed or expired
      const getDeadlineBucket = (item: EvaluatedDiscoveryItem, closed: boolean) => {
        if (closed) return 3;
        if (item.isUnknownDeadline) return 2;
        if (item.isRollingDeadline) return 1;
        if (item.deadlineMetrics.daysRemaining !== null) return 0;
        return 2;
      };

      const bucketA = getDeadlineBucket(a, aClosed);
      const bucketB = getDeadlineBucket(b, bClosed);
      if (bucketA !== bucketB) return bucketA - bucketB;

      if (bucketA === 0) {
        const daysA = a.deadlineMetrics.daysRemaining ?? 9999;
        const daysB = b.deadlineMetrics.daysRemaining ?? 9999;
        if (daysA !== daysB) return daysA - daysB;
      }

      const eligDiff =
        getEligibilityRank(a.eligibility.status) -
        getEligibilityRank(b.eligibility.status);
      if (eligDiff !== 0) return eligDiff;

      return a.opp.id.localeCompare(b.opp.id);
    }

    // 2. Newest Discovered
    if (sortBy === 'newest_discovered') {
      if (aClosed !== bClosed) return aClosed ? 1 : -1;

      const delayA = a.opp.discoveryDelayHours ?? 999;
      const delayB = b.opp.discoveryDelayHours ?? 999;
      if (delayA !== delayB) return delayA - delayB;

      const verA = parseVerificationTimestampScore(
        a.opp.firstDiscoveredAt,
        a.opp.lastChecked
      );
      const verB = parseVerificationTimestampScore(
        b.opp.firstDiscoveredAt,
        b.opp.lastChecked
      );
      if (verA !== verB) return verB - verA;

      return a.opp.id.localeCompare(b.opp.id);
    }

    // 3. Recently Verified
    if (sortBy === 'recently_verified') {
      if (aClosed !== bClosed) return aClosed ? 1 : -1;

      const verA = parseVerificationTimestampScore(
        a.opp.lastVerifiedAt,
        a.opp.lastChecked
      );
      const verB = parseVerificationTimestampScore(
        b.opp.lastVerifiedAt,
        b.opp.lastChecked
      );
      if (verA !== verB) return verB - verA;

      // Secondary: Official source ahead of partner/community when timestamps tie
      const officialA = a.opp.sourceType === 'Official source' ? 0 : 1;
      const officialB = b.opp.sourceType === 'Official source' ? 0 : 1;
      if (officialA !== officialB) return officialA - officialB;

      return a.opp.id.localeCompare(b.opp.id);
    }

    // 4. Stipend / Compensation: High to Low
    if (sortBy === 'stipend_high_to_low') {
      if (aClosed !== bClosed) return aClosed ? 1 : -1;

      const hasCompA = a.parsedMonthlyStipendInr !== null;
      const hasCompB = b.parsedMonthlyStipendInr !== null;
      if (hasCompA !== hasCompB) return hasCompA ? -1 : 1;

      if (hasCompA && hasCompB) {
        const diff =
          (b.parsedMonthlyStipendInr ?? 0) - (a.parsedMonthlyStipendInr ?? 0);
        if (diff !== 0) return diff;
      }

      const eligDiff =
        getEligibilityRank(a.eligibility.status) -
        getEligibilityRank(b.eligibility.status);
      if (eligDiff !== 0) return eligDiff;

      return a.opp.id.localeCompare(b.opp.id);
    }

    // 5. Default: Most Relevant (Hard Eligibility Stage 1 -> Search & Recommendation Relevance Stage 2 -> Deadline -> Deterministic ID)
    if (aClosed !== bClosed) return aClosed ? 1 : -1;

    // Never let a failed mandatory requirement ('Not eligible') override an 'Eligible' opportunity
    const eligRankA = getEligibilityRank(a.eligibility.status);
    const eligRankB = getEligibilityRank(b.eligibility.status);
    if (
      (eligRankA === 2 || eligRankB === 2) &&
      eligRankA !== eligRankB &&
      a.searchMatch.matchedFields.length === b.searchMatch.matchedFields.length
    ) {
      return eligRankA - eligRankB;
    }

    if (b.searchMatch.score !== a.searchMatch.score) {
      return b.searchMatch.score - a.searchMatch.score;
    }

    const recScoreA = a.recommendationScore ?? 0;
    const recScoreB = b.recommendationScore ?? 0;
    if (recScoreB !== recScoreA) {
      return recScoreB - recScoreA;
    }

    const eligDiff = eligRankA - eligRankB;
    if (eligDiff !== 0) return eligDiff;

    const daysA = a.isUnknownDeadline
      ? 9998
      : a.isRollingDeadline
      ? 9990
      : a.deadlineMetrics.daysRemaining ?? 9999;
    const daysB = b.isUnknownDeadline
      ? 9998
      : b.isRollingDeadline
      ? 9990
      : b.deadlineMetrics.daysRemaining ?? 9999;
    if (daysA !== daysB) return daysA - daysB;

    return a.opp.id.localeCompare(b.opp.id);
  });
}
