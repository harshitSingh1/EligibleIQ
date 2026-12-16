import { describe, expect, it } from 'bun:test';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import { isLivePublicRecord, publicCatalogueRecord, readCatalogueRecord } from '@/lib/catalogue/records';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';

describe('Phase 01 production boundaries', () => {
  it('rejects legacy seed listings without evidence and all demo records', () => {
    const record = { ...INITIAL_OPPORTUNITIES[0], status: 'published' as const, lifecycleState: 'published' as const, lastVerifiedAt: undefined, verificationStatus: undefined };
    expect(isLivePublicRecord(record)).toBe(false);
    expect(isLivePublicRecord({ ...record, id: 'new-unverified-record', isDemoData: false })).toBe(false);
    expect(
      isLivePublicRecord({
        ...record,
        id: 'new-reviewed-record',
        isDemoData: false,
        verificationStatus: 'officially_verified',
        lastVerifiedAt: '2026-12-10T10:00:00Z',
      })
    ).toBe(true);
    expect(
      isLivePublicRecord({
        ...record,
        id: 'new-demo-record',
        isDemoData: true,
        verificationStatus: 'officially_verified',
        lastVerifiedAt: '2026-12-10T10:00:00Z',
      })
    ).toBe(false);
  });
  it('rejects explicit unverified publication and unsafe secondary URLs', () => {
    const record = { ...INITIAL_OPPORTUNITIES[0], id: 'reviewed-record', status: 'published' as const, lifecycleState: 'published' as const, isDemoData: false };
    expect(isLivePublicRecord({ ...record, verificationStatus: 'needs_review' })).toBe(false);
    expect(isLivePublicRecord({ ...record, verificationStatus: 'community_unverified' })).toBe(false);
    expect(readCatalogueRecord(record.id, { ...record, applicationUrl: 'javascript:alert(1)' })).toBeNull();
    expect(readCatalogueRecord(record.id, { ...record, canonicalUrl: 'https://user:pass@example.org' })).toBeNull();
    expect(readCatalogueRecord('../invalid', record)).toBeNull();
    expect(readCatalogueRecord(record.id, { ...record, title: ' ' })).toBeNull();
  });
  it('does not expose reviewer or submitter metadata on public records', () => {
    const record = { ...INITIAL_OPPORTUNITIES[0], createdBy: 'private-owner', verifiedBy: 'private-reviewer', verificationNotes: 'private note' };
    const safe = publicCatalogueRecord(record);
    expect(safe.createdBy).toBe('');
    expect(safe.verifiedBy).toBeUndefined();
    expect(safe.verificationNotes).toBeUndefined();
  });
  it('rejects missing and synthetic bearer tokens without provider access', async () => {
    expect((await verifyRequestAuthToken(null)).authenticated).toBe(false);
    expect((await verifyRequestAuthToken('Bearer e30.e30.sig_verified_maukaloop')).authenticated).toBe(false);
  });
});
