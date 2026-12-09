import { describe, expect, it } from 'bun:test';
import { inspectFirestoreInventory, type InventoryReader } from '../services/firestore-inventory';

describe('01B.05E read-only inventory', () => {
  it('reports ownership conflicts and tombstones without exposing document payloads', async () => {
    const reader: InventoryReader = async (domain) => ({
      documents: domain === 'studentApplicationDetails' ? [
        { id: 'legacy', data: { userId: 'student_a', opportunityId: 'opp_a', deleted: true, notes: 'private note' } },
      ] : domain === 'legacyApplications' ? [
        { id: 'app-opp_a', parentUid: 'student_a', data: { userId: 'student_b', opportunityId: 'opp_a' } },
      ] : [],
      nextCursor: null,
    });
    const result = await inspectFirestoreInventory(reader);
    expect(result.complete).toBe(true);
    expect(result.mode).toBe('read-only');
    expect(result.reports.find(r => r.domain === 'studentApplicationDetails')).toMatchObject({ count: 1, noncanonicalIds: 1, tombstones: 1 });
    expect(result.reports.find(r => r.domain === 'legacyApplications')?.ownershipIssues).toBe(1);
    expect(JSON.stringify(result)).not.toContain('private note');
    expect(JSON.stringify(result)).not.toContain('student_a');
  });
  it('marks bounded scans incomplete and rejects repeated cursors', async () => {
    const reader: InventoryReader = async () => ({ documents: [], nextCursor: 'same' });
    expect((await inspectFirestoreInventory(reader, 1, 1)).complete).toBe(false);
    await expect(inspectFirestoreInventory(reader, 1, 2)).rejects.toThrow('cursor did not advance');
    await expect(inspectFirestoreInventory(reader, 501)).rejects.toThrow('Invalid inventory bounds');
  });
});
