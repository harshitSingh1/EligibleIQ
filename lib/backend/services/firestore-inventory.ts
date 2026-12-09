/**
 * Read-only Firestore migration inventory. No mutation methods are exposed.
 * The operator supplies an authorized, bounded page reader. No cloud access
 * occurs on import, and this module never initializes Firebase.
 */
export interface InventoryDocument {
  id: string;
  data: Record<string, unknown>;
  parentUid?: string;
}
export type InventoryDomain = 'users' | 'applications' | 'legacyApplications' |
  'studentPrivateState' | 'studentApplicationDetails' | 'organizationMemberships' |
  'admins' | 'opportunities';
export interface InventoryPage {
  documents: readonly InventoryDocument[];
  nextCursor: string | null;
}
export type InventoryReader = (domain: InventoryDomain, cursor: string | null, limit: number) => Promise<InventoryPage>;
export const INVENTORY_DOMAINS: readonly InventoryDomain[] = [
  'users', 'applications', 'legacyApplications', 'studentPrivateState',
  'studentApplicationDetails', 'organizationMemberships', 'admins', 'opportunities',
];
const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);

/** Report counts only: never emit raw private profiles, notes, email or IDs. */
export async function inspectFirestoreInventory(read: InventoryReader, pageSize = 100, maxPages = 10) {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500 ||
      !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 100) {
    throw new Error('Invalid inventory bounds');
  }
  const reports = [];
  for (const domain of INVENTORY_DOMAINS) {
    let cursor: string | null = null;
    let count = 0, ownershipIssues = 0, noncanonicalIds = 0, tombstones = 0;
    let complete = false;
    const seen = new Set<string>();
    for (let page = 0; page < maxPages; page++) {
      const result = await read(domain, cursor, pageSize);
      if (result.documents.length > pageSize) throw new Error('Inventory reader exceeded page size');
      for (const doc of result.documents) {
        count++;
        const d = doc.data;
        if (domain === 'applications' || domain === 'legacyApplications' || domain === 'studentApplicationDetails') {
          const uid = domain === 'legacyApplications' ? doc.parentUid : d.userId;
          const opp = d.opportunityId;
          if (!validId(uid) || !validId(opp) || (d.userId !== undefined && d.userId !== uid)) ownershipIssues++;
          else if (domain !== 'legacyApplications' && doc.id !== uid + '_' + opp) noncanonicalIds++;
          if (domain === 'studentApplicationDetails' && d.deleted === true) tombstones++;
        } else if (domain === 'organizationMemberships') {
          const uid = d.uid ?? d.userId;
          if (!validId(uid) || !validId(d.organizationId) || (d.uid !== undefined && d.uid !== uid) ||
              (d.userId !== undefined && d.userId !== uid)) ownershipIssues++;
          else if (doc.id !== d.organizationId + '_' + uid || (d.id !== undefined && d.id !== doc.id)) noncanonicalIds++;
        } else if (domain === 'users' || domain === 'admins' || domain === 'studentPrivateState') {
          if (!validId(doc.id) || (d.uid !== undefined && d.uid !== doc.id) ||
              (d.userId !== undefined && d.userId !== doc.id)) ownershipIssues++;
        }
      }
      if (result.nextCursor === null) { complete = true; break; }
      if (seen.has(result.nextCursor)) throw new Error('Inventory cursor did not advance');
      seen.add(result.nextCursor);
      cursor = result.nextCursor;
    }
    reports.push({ domain, count, ownershipIssues, noncanonicalIds, tombstones, complete });
  }
  return { mode: 'read-only' as const, complete: reports.every(r => r.complete), reports };
}
