import { describe, expect, it } from 'bun:test';
import { authorizeScheduler } from '../workers/durable-worker-lease';
import { stageNewRecurringCycleDraft } from '../workers/freshness-worker';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';

describe('01B.07 worker security primitives', () => {
  it('fails closed for missing, short or incorrect scheduler credentials', () => {
    const secret = 'test-only-scheduler-secret-32-characters';
    expect(authorizeScheduler(null, secret)).toBe(false);
    expect(authorizeScheduler('Bearer ' + secret, undefined)).toBe(false);
    expect(authorizeScheduler('Bearer short', 'short')).toBe(false);
    expect(authorizeScheduler('Bearer ' + secret + 'x', secret)).toBe(false);
    expect(authorizeScheduler('Basic ' + secret, secret)).toBe(false);
    expect(authorizeScheduler('Bearer ' + secret, secret)).toBe(true);
  });
  it('does not transfer verification evidence to a new cycle', () => {
    const historical = {
      ...INITIAL_OPPORTUNITIES[0],
      status: 'published' as const,
      lifecycleState: 'published' as const,
      verificationStatus: 'officially_verified' as const,
      lastVerifiedAt: '2026-01-01T00:00:00Z',
      verifiedBy: 'reviewer',
    };
    const result = stageNewRecurringCycleDraft({
      historicalOpportunity: historical,
      newCycleYear: 2027,
      newDeadlineDateIso: '2027-12-01',
      stagedByUid: 'operator',
    });
    expect(result.historicalRecordUnchanged).toEqual(historical);
    expect(result.newCycleDraft.status).toBe('pending_review');
    expect(result.newCycleDraft.lifecycleState).toBe('needs_review');
    expect(result.newCycleDraft.verificationStatus).toBe('needs_review');
    expect(result.newCycleDraft.lastVerifiedAt).toBeUndefined();
    expect(result.newCycleDraft.verifiedBy).toBeUndefined();
  });
});
