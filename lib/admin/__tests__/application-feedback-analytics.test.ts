import { describe, expect, it } from 'bun:test';
import { buildApplicationFeedbackAnalytics, countOpenAvailabilityReports, type ApplicationOutcomeInput } from '../application-feedback-analytics';
import { buildUnifiedModerationInbox } from '../moderation-hub';
import type { IssueReportRecord } from '@/lib/opportunities-data';
const listing = { id: 'opp-a', title: 'Official opportunity', organization: 'Employer' };
const core = (userId: string, stage: string, opportunityId = listing.id): ApplicationOutcomeInput => ({ id: userId + '_' + opportunityId, userId, opportunityId, stage });
const applied = Array.from({ length: 5 }, (_, i) => core('applied-' + i, 'Applied'));
const negative = Array.from({ length: 5 }, (_, i) => core('private-' + i, 'Interested'));
const details = negative.map((x) => ({ ...x, notAppliedReason: 'not_eligible' }));
const base = { catalogue: [listing], catalogueScopePartial: false, applications: [...applied, ...negative], details, reports: [], outcomesTruncated: false, reportsTruncated: false };
function report(id: string, reporterId: string, reason: IssueReportRecord['reason'], status: IssueReportRecord['status'] = 'open'): IssueReportRecord {
  return { id, reporterId, opportunityId: listing.id, opportunityTitle: listing.title, reason, details: '', status, resolutionNotes: '', createdAt: '2026-12-20T10:00:00Z' };
}
describe('Application feedback aggregates', () => {
  it('counts distinct canonical current outcomes, excludes saved-only/tombstoned/mismatched rows, and returns no identities', () => {
    const deleted = core('deleted-user', 'Applied');
    const forged = core('forged-user', 'Applied');
    const result = buildApplicationFeedbackAnalytics({ ...base, applications: [...base.applications, core('saved-only', 'Saved'), deleted, forged, applied[0], { ...applied[0], id: 'legacy-duplicate' }],
      details: [...details, { ...deleted, notAppliedReason: null, deleted: true }, { ...forged, notAppliedReason: null, userId: 'wrong-owner' }] });
    expect(result.outcomes).toEqual([{ ...listing, appliedCount: 5, notAppliedCount: 5, appliedSharePercent: 50 }]);
    expect(result.reasons[0]?.distinctAccounts).toBe(5);
    expect(JSON.stringify(result)).not.toContain('private-');
    expect(JSON.stringify(result)).not.toContain('applied-');
  });
  it('suppresses complementary small cells, incomplete scans, and unavailable storage', () => {
    const small = buildApplicationFeedbackAnalytics({ ...base, applications: [...applied, negative[0], negative[0]] });
    expect(small.outcomes).toEqual([]); expect(small.reasons).toEqual([]);
    expect(buildApplicationFeedbackAnalytics({ ...base, outcomesTruncated: true }).outcomes).toEqual([]);
    expect(buildApplicationFeedbackAnalytics({ ...base, details: null }).outcomeAvailability).toBe('unavailable');
  });
  it('respects reason clears and explicit submitted history', () => {
    const rows = Array.from({ length: 5 }, (_, i) => core('previous-' + i, 'Withdrawn'));
    const legacy = { ...core('cleared', 'Preparing'), notAppliedReason: 'expired' };
    const result = buildApplicationFeedbackAnalytics({ ...base, applications: [...rows, legacy, core('unknown', 'Withdrawn')], details: [
      ...rows.map((r) => ({ ...r, appliedAt: '2026-12-20', notAppliedReason: 'expired' })), { ...legacy, notAppliedReason: null },
    ] });
    expect(result.outcomes[0]?.appliedSharePercent).toBe(100); expect(result.reasons).toEqual([]);
  });
  it('counts open distinct availability reporters, not duplicate, resolved or unrelated reports', () => {
    const reports = [report('r1', 'student-a', 'Broken link'), report('r2', 'student-a', 'Broken link'), report('r3', 'student-b', 'Expired opportunity'), report('r4', 'student-a', 'Expired opportunity'), report('r5', 'student-c', 'Broken link', 'resolved'), report('r6', 'student-d', 'Wrong deadline')];
    expect(countOpenAvailabilityReports(reports).get(listing.id)).toEqual({ opportunityId: listing.id, brokenLinkReporters: 1, expiredReporters: 2, distinctReporters: 2 });
    const result = buildApplicationFeedbackAnalytics({ ...base, reports, reportsTruncated: true });
    expect(result.reportAvailability).toBe('partial'); expect(result.availabilityReports[0]?.distinctReporters).toBe(2);
    expect(JSON.stringify(result)).not.toContain('student-a');
  });
  it('boosts queue priority only for independent open availability reports', () => {
    const a = report('r1', 'student-a', 'Broken link'), b = report('r2', 'student-a', 'Broken link'), c = report('r3', 'student-b', 'Expired opportunity');
    const build = (reports: IssueReportRecord[]) => buildUnifiedModerationInbox({ opportunities: [], stagingItems: [], organizations: [], submissions: [], campaigns: [], reports, referenceMs: Date.parse('2026-12-20T12:00:00Z') });
    expect(build([a,b])[0]?.priorityScore).toBe(build([a])[0]?.priorityScore);
    expect(build([a,b,c])[0]!.priorityScore).toBeGreaterThan(build([a])[0]!.priorityScore);
    expect(build([a,b,c])[0]?.actionable).toBe(true);
    expect(build([a,b,c])[0]?.attentionReasons.join(' ')).toContain('2 distinct accounts');
    expect(build([a,{...c,status:'dismissed'}])[0]?.priorityScore).toBe(build([a])[0]?.priorityScore);
  });
});
