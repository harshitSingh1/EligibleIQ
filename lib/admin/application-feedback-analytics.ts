import { normalizeNotAppliedReason, NOT_APPLIED_REASONS, type NotAppliedReason } from '@/lib/tracker/application-feedback';

export const APPLICATION_OUTCOME_PRIVACY_THRESHOLD = 5;
export const APPLICATION_OUTCOME_SCAN_LIMIT = 1000;
export const OPEN_AVAILABILITY_REPORT_SCAN_LIMIT = 250;
export type FeedbackAvailability = 'available' | 'partial' | 'unavailable';
export interface ApplicationOutcomeInput {
  id: string;
  userId?: unknown;
  opportunityId?: unknown;
  stage?: unknown;
  appliedAt?: unknown;
  notAppliedReason?: unknown;
  deleted?: unknown;
}
export interface FeedbackCatalogueListing { id: string; title: string; organization: string }
export interface AvailabilityReportInput { opportunityId?: unknown; reporterId?: unknown; reason?: unknown; status?: unknown }
export interface AvailabilityReportCounts { opportunityId: string; brokenLinkReporters: number; expiredReporters: number; distinctReporters: number }
export interface ApplicationOutcomeRow extends FeedbackCatalogueListing { appliedCount: number; notAppliedCount: number; appliedSharePercent: number }
export type AvailabilityReportRow = FeedbackCatalogueListing & AvailabilityReportCounts;
export interface ApplicationFeedbackAnalytics {
  outcomeAvailability: FeedbackAvailability;
  reportAvailability: FeedbackAvailability;
  privacyThreshold: number;
  outcomes: ApplicationOutcomeRow[];
  reasons: { reason: NotAppliedReason; label: string; distinctAccounts: number }[];
  availabilityReports: AvailabilityReportRow[];
  catalogueScopePartial: boolean;
}
function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}
function isCanonical(record: ApplicationOutcomeInput): record is ApplicationOutcomeInput & { userId: string; opportunityId: string } {
  return validId(record.userId) && validId(record.opportunityId) && record.id === record.userId + '_' + record.opportunityId;
}
/** Count explicitly submitted open reports once per account/listing and per reason. */
export function countOpenAvailabilityReports(reports: readonly AvailabilityReportInput[]): Map<string, AvailabilityReportCounts> {
  const groups = new Map<string, { broken: Set<string>; expired: Set<string>; all: Set<string> }>();
  for (const report of reports) {
    if (report.status !== 'open' || !validId(report.opportunityId) || !validId(report.reporterId) ||
        (report.reason !== 'Broken link' && report.reason !== 'Expired opportunity')) continue;
    let group = groups.get(report.opportunityId);
    if (!group) { group = { broken: new Set(), expired: new Set(), all: new Set() }; groups.set(report.opportunityId, group); }
    (report.reason === 'Broken link' ? group.broken : group.expired).add(report.reporterId);
    group.all.add(report.reporterId);
  }
  return new Map([...groups].map(([opportunityId, g]) => [opportunityId, {
    opportunityId, brokenLinkReporters: g.broken.size, expiredReporters: g.expired.size, distinctReporters: g.all.size,
  }]));
}
function validAppliedDate(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0 && Number.isFinite(Date.parse(value));
}
/** Current canonical tracker snapshot, never employer-confirmed or click conversion.
 * Hide an entire rate when either nonzero cell has fewer than k accounts. Do not
 * return raw identities or exact outcome rates from incomplete scans. */
export function buildApplicationFeedbackAnalytics(params: {
  catalogue: readonly FeedbackCatalogueListing[];
  catalogueScopePartial: boolean;
  applications: readonly ApplicationOutcomeInput[] | null;
  details: readonly ApplicationOutcomeInput[] | null;
  reports: readonly AvailabilityReportInput[] | null;
  outcomesTruncated: boolean;
  reportsTruncated: boolean;
}): ApplicationFeedbackAnalytics {
  const { catalogue, catalogueScopePartial, applications, details, reports, outcomesTruncated, reportsTruncated } = params;
  const k = APPLICATION_OUTCOME_PRIVACY_THRESHOLD;
  const listings = new Map(catalogue.map((l) => [l.id, l]));
  const result: ApplicationFeedbackAnalytics = {
    outcomeAvailability: applications === null || details === null ? 'unavailable' : outcomesTruncated ? 'partial' : 'available',
    reportAvailability: reports === null ? 'unavailable' : reportsTruncated ? 'partial' : 'available',
    privacyThreshold: k, outcomes: [], reasons: [], availabilityReports: [], catalogueScopePartial,
  };
  if (result.outcomeAvailability === 'available' && applications && details) {
    const sidecars = new Map(details.map((d) => [d.id, d]));
    const seen = new Set<string>();
    const counts = new Map<string, { applied: number; notApplied: number }>();
    const reasonAccounts = new Map<NotAppliedReason, Set<string>>();
    for (const app of applications) {
      if (!isCanonical(app) || !listings.has(app.opportunityId) || seen.has(app.id)) continue;
      seen.add(app.id);
      const side = sidecars.get(app.id);
      if (app.deleted === true || (side && (!isCanonical(side) || side.userId !== app.userId || side.opportunityId !== app.opportunityId || side.deleted === true))) continue;
      if (typeof app.stage !== 'string') continue;
      const prior = validAppliedDate(side?.appliedAt ?? app.appliedAt);
      const reason = normalizeNotAppliedReason(side?.notAppliedReason !== undefined ? side.notAppliedReason : app.notAppliedReason, app.stage, prior);
      const applied = prior || ['Applied', 'Assessment', 'Interview', 'Selected'].includes(app.stage);
      if (!applied && !reason) continue;
      let count = counts.get(app.opportunityId);
      if (!count) { count = { applied: 0, notApplied: 0 }; counts.set(app.opportunityId, count); }
      if (applied) count.applied++;
      else if (reason) {
        count.notApplied++;
        let accounts = reasonAccounts.get(reason);
        if (!accounts) { accounts = new Set(); reasonAccounts.set(reason, accounts); }
        accounts.add(app.userId);
      }
    }
    for (const [id, count] of counts) {
      const total = count.applied + count.notApplied;
      if (total < k || (count.applied > 0 && count.applied < k) || (count.notApplied > 0 && count.notApplied < k)) continue;
      const listing = listings.get(id)!;
      result.outcomes.push({ id: listing.id, title: listing.title, organization: listing.organization,
        appliedCount: count.applied, notAppliedCount: count.notApplied, appliedSharePercent: Math.round(count.applied / total * 1000) / 10 });
    }
    result.outcomes.sort((a, b) => (b.appliedCount + b.notAppliedCount) - (a.appliedCount + a.notAppliedCount) || a.id.localeCompare(b.id));
    for (const [reason, accounts] of reasonAccounts) {
      if (accounts.size >= k) result.reasons.push({ reason, label: NOT_APPLIED_REASONS[reason], distinctAccounts: accounts.size });
    }
    result.reasons.sort((a, b) => b.distinctAccounts - a.distinctAccounts || a.reason.localeCompare(b.reason));
  }
  if (reports) {
    for (const [id, count] of countOpenAvailabilityReports(reports)) {
      const listing = listings.get(id);
      if (!listing) continue;
      result.availabilityReports.push({ id: listing.id, title: listing.title, organization: listing.organization, ...count });
    }
    result.availabilityReports.sort((a, b) => b.distinctReporters - a.distinctReporters || a.id.localeCompare(b.id));
  }
  return result;
}
