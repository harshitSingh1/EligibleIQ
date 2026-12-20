import { describe, expect, it } from 'bun:test';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import { canRecordNotApplied, isNotAppliedReason, normalizeNotAppliedReason, reportForNotAppliedReason } from '../application-feedback';
import { upsertCanonicalApplication, unsaveOpportunityPreservingHistory } from '../tracker-calendar-engine';

describe('Application outcome feedback', () => {
  it('only accepts known reasons and never treats personal preferences as listing defects', () => {
    expect(isNotAppliedReason('expired')).toBe(true);
    expect(isNotAppliedReason('__proto__')).toBe(false);
    expect(isNotAppliedReason('arbitrary')).toBe(false);
    expect(reportForNotAppliedReason('expired')?.reason).toBe('Expired opportunity');
    expect(reportForNotAppliedReason('broken_link')?.reason).toBe('Broken link');
    for (const reason of ['not_eligible', 'applying_later', 'not_interested', 'portal_error', 'other'] as const) {
      expect(reportForNotAppliedReason(reason)).toBeNull();
    }
  });
  it('does not offer negative application feedback for submitted or terminal stages', () => {
    expect(canRecordNotApplied('Saved')).toBe(true);
    expect(canRecordNotApplied('Preparing')).toBe(true);
    for (const stage of ['Applied', 'Assessment', 'Interview', 'Selected', 'Rejected', 'Withdrawn']) {
      expect(canRecordNotApplied(stage)).toBe(false);
      expect(normalizeNotAppliedReason('expired', stage)).toBeNull();
    }
    expect(normalizeNotAppliedReason('expired', 'Interested', '2026-12-20')).toBeNull();
  });
  it('retains the reason as private tracker history when unsaved and clears it on application', () => {
    const opportunity = INITIAL_OPPORTUNITIES[0];
    const initial = upsertCanonicalApplication({
      existingApplications: [], opportunity, userId: 'student-1',
      stage: 'Interested', notAppliedReason: 'broken_link',
    });
    expect(initial.updatedApplication.notAppliedReason).toBe('broken_link');
    expect(initial.updatedApplication.appliedAt).toBeUndefined();
    const unsaved = unsaveOpportunityPreservingHistory(initial.applications, opportunity.id);
    expect(unsaved.applications[0]?.notAppliedReason).toBe('broken_link');
    const applied = upsertCanonicalApplication({
      existingApplications: initial.applications, opportunity, userId: 'student-1', stage: 'Applied',
    });
    expect(applied.updatedApplication.notAppliedReason).toBeNull();
    expect(applied.updatedApplication.appliedAt).toBeDefined();
  });
});
