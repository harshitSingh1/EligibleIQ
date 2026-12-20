import type { Firestore } from 'firebase-admin/firestore';
import {
  APPLICATION_OUTCOME_SCAN_LIMIT, OPEN_AVAILABILITY_REPORT_SCAN_LIMIT, buildApplicationFeedbackAnalytics,
  type ApplicationFeedbackAnalytics, type ApplicationOutcomeInput, type AvailabilityReportInput, type FeedbackCatalogueListing,
} from '@/lib/admin/application-feedback-analytics';

/** Only invoked by the permission-gated analytics endpoint. Read projected fields
 * in a consistent read-only tracker snapshot; return aggregates, not private rows. */
export async function loadApplicationFeedbackAnalytics(db: Firestore, catalogue: readonly FeedbackCatalogueListing[] | null, catalogueScopePartial: boolean): Promise<ApplicationFeedbackAnalytics> {
  const cap = APPLICATION_OUTCOME_SCAN_LIMIT;
  const reportCap = OPEN_AVAILABILITY_REPORT_SCAN_LIMIT;
  if (catalogue === null) return buildApplicationFeedbackAnalytics({ catalogue: [], catalogueScopePartial: false, applications: null, details: null, reports: null, outcomesTruncated: false, reportsTruncated: false });
  const [outcomesResult, reportsResult] = await Promise.allSettled([
    db.runTransaction(async (tx) => Promise.all([
      tx.get(db.collection('applications').select('userId', 'opportunityId', 'stage', 'appliedAt', 'notAppliedReason', 'deleted').limit(cap + 1)),
      tx.get(db.collection('studentApplicationDetails').select('userId', 'opportunityId', 'appliedAt', 'notAppliedReason', 'deleted').limit(cap + 1)),
    ]), { readOnly: true }),
    db.collection('reports').where('status', '==', 'open').select('opportunityId', 'reporterId', 'reason', 'status').limit(reportCap + 1).get(),
  ]);
  const outcomes = outcomesResult.status === 'fulfilled' ? outcomesResult.value : null;
  const reports = reportsResult.status === 'fulfilled' ? reportsResult.value : null;
  return buildApplicationFeedbackAnalytics({
    catalogue, catalogueScopePartial,
    applications: outcomes ? outcomes[0].docs.slice(0, cap).map((d) => ({ ...d.data(), id: d.id }) as ApplicationOutcomeInput) : null,
    details: outcomes ? outcomes[1].docs.slice(0, cap).map((d) => ({ ...d.data(), id: d.id }) as ApplicationOutcomeInput) : null,
    reports: reports ? reports.docs.slice(0, reportCap).map((d) => d.data() as AvailabilityReportInput) : null,
    outcomesTruncated: outcomes !== null && (outcomes[0].size > cap || outcomes[1].size > cap),
    reportsTruncated: reports !== null && reports.size > reportCap,
  });
}
