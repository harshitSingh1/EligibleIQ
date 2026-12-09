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
export type InventoryDomain =
  | 'users'
  | 'applications'
  | 'legacyApplications'
  | 'studentPrivateState'
  | 'studentApplicationDetails'
  | 'organizationMemberships'
  | 'admins'
  | 'opportunities';
export interface InventoryPage {
  documents: readonly InventoryDocument[];
  nextCursor: string | null;
}
export type InventoryReader = (
  domain: InventoryDomain,
  cursor: string | null,
  limit: number
) => Promise<InventoryPage>;

export const INVENTORY_DOMAINS: readonly InventoryDomain[] = [
  'users',
  'applications',
  'legacyApplications',
  'studentPrivateState',
  'studentApplicationDetails',
  'organizationMemberships',
  'admins',
  'opportunities',
];

export const EXPECTED_FIRESTORE_PROJECT_ID = 'maukaloop';
export const EXPECTED_FIRESTORE_DATABASE_ID =
  'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11';

const VALID_ORG_ROLES = new Set([
  'organization_owner',
  'organization_admin',
  'opportunity_manager',
  'analyst',
  'owner',
  'admin',
  'editor',
  'viewer',
]);
const VALID_ORG_STATUSES = new Set(['active', 'invited', 'suspended', 'revoked']);
const VALID_ADMIN_ROLES = new Set(['super_admin', 'admin', 'moderator', 'viewer']);
const VALID_ADMIN_STATUSES = new Set(['active', 'revoked', 'suspended']);

const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);

function isValidTimestampValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 946_684_800_000 && value <= 4_102_444_800_000;
  }
  if (typeof value === 'string') {
    if (!value.trim()) return false;
    const ms = Date.parse(value);
    return Number.isFinite(ms);
  }
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; seconds?: unknown; _seconds?: unknown };
    if (typeof obj.toDate === 'function') {
      const dt = obj.toDate();
      return dt instanceof Date && Number.isFinite(dt.getTime());
    }
    const sec = obj.seconds ?? obj._seconds;
    if (typeof sec === 'number') {
      return Number.isFinite(sec) && sec >= 946_684_800 && sec <= 4_102_444_800;
    }
  }
  return false;
}

function countInvalidTimestamps(data: Record<string, unknown>, fields: readonly string[]): number {
  let bad = 0;
  for (const field of fields) {
    if (data[field] !== undefined && data[field] !== null && !isValidTimestampValue(data[field])) {
      bad += 1;
    }
  }
  return bad;
}

export interface DomainInventoryReport {
  domain: InventoryDomain;
  count: number;
  ownershipIssues: number;
  noncanonicalIds: number;
  tombstones: number;
  duplicateApplications: number;
  invalidTimestamps: number;
  inconsistentOpportunityIds: number;
  malformedMemberships: number;
  legacySchemaDifferences: number;
  complete: boolean;
}

export interface FirestoreInventorySummary {
  mode: 'read-only';
  complete: boolean;
  reports: DomainInventoryReport[];
  crossDomainDuplicateApplications: number;
}

/** Report counts only: never emit raw private profiles, notes, email or IDs. */
export async function inspectFirestoreInventory(
  read: InventoryReader,
  pageSize = 100,
  maxPages = 10
): Promise<FirestoreInventorySummary> {
  if (
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 500 ||
    !Number.isInteger(maxPages) ||
    maxPages < 1 ||
    maxPages > 100
  ) {
    throw new Error('Invalid inventory bounds');
  }

  const reports: DomainInventoryReport[] = [];
  const rootAppKeys = new Set<string>();
  const legacyAppKeys = new Set<string>();

  for (const domain of INVENTORY_DOMAINS) {
    let cursor: string | null = null;
    let count = 0;
    let ownershipIssues = 0;
    let noncanonicalIds = 0;
    let tombstones = 0;
    let duplicateApplications = 0;
    let invalidTimestamps = 0;
    let inconsistentOpportunityIds = 0;
    let malformedMemberships = 0;
    let legacySchemaDifferences = 0;
    let complete = false;
    const seenCursors = new Set<string>();
    const seenDomainKeys = new Set<string>();

    for (let page = 0; page < maxPages; page++) {
      const result = await read(domain, cursor, pageSize);
      if (result.documents.length > pageSize) {
        throw new Error('Inventory reader exceeded page size');
      }

      for (const doc of result.documents) {
        count += 1;
        const d = doc.data;

        invalidTimestamps += countInvalidTimestamps(d, [
          'updatedAt',
          'createdAt',
          'savedAt',
          'deletedAtMs',
          'lastClientModifiedMs',
          'joinedAt',
          'assignedAt',
          'lastVerifiedAt',
        ]);

        if (
          domain === 'applications' ||
          domain === 'legacyApplications' ||
          domain === 'studentApplicationDetails'
        ) {
          const uid = domain === 'legacyApplications' ? doc.parentUid : d.userId;
          const opp = d.opportunityId;
          const hasValidUid = validId(uid);
          const hasValidOpp = validId(opp);

          if (domain === 'legacyApplications') {
            legacySchemaDifferences += 1;
            if (doc.id.startsWith('app-') && hasValidOpp && doc.id.slice(4) !== opp) {
              inconsistentOpportunityIds += 1;
            }
          } else if (hasValidUid && doc.id.startsWith(`${uid}_`) && hasValidOpp) {
            if (doc.id.slice(uid.length + 1) !== opp) {
              inconsistentOpportunityIds += 1;
            }
          }

          if (!hasValidOpp) {
            inconsistentOpportunityIds += 1;
          }

          if (
            !hasValidUid ||
            !hasValidOpp ||
            (d.userId !== undefined && d.userId !== uid)
          ) {
            ownershipIssues += 1;
          } else {
            const compositeKey = `${uid}::${opp}`;
            if (seenDomainKeys.has(compositeKey)) {
              duplicateApplications += 1;
            } else {
              seenDomainKeys.add(compositeKey);
            }
            if (domain === 'applications') rootAppKeys.add(compositeKey);
            if (domain === 'legacyApplications') legacyAppKeys.add(compositeKey);

            if (domain !== 'legacyApplications' && doc.id !== `${uid}_${opp}`) {
              noncanonicalIds += 1;
              legacySchemaDifferences += 1;
            }
          }

          if (d.updatedAt === undefined && (d.savedAt !== undefined || d.lastClientModifiedMs !== undefined)) {
            legacySchemaDifferences += 1;
          }
          if (domain === 'studentApplicationDetails' && d.deleted === true) {
            tombstones += 1;
          }
        } else if (domain === 'organizationMemberships') {
          const uid = d.uid ?? d.userId;
          if (d.userId !== undefined && d.uid === undefined) {
            legacySchemaDifferences += 1;
          }
          const roleValid = typeof d.role === 'string' && VALID_ORG_ROLES.has(d.role);
          const statusValid = typeof d.status === 'string' && VALID_ORG_STATUSES.has(d.status);
          if (!roleValid || !statusValid) {
            malformedMemberships += 1;
          }
          if (
            !validId(uid) ||
            !validId(d.organizationId) ||
            (d.uid !== undefined && d.uid !== uid) ||
            (d.userId !== undefined && d.userId !== uid)
          ) {
            ownershipIssues += 1;
          } else if (
            doc.id !== `${d.organizationId}_${uid}` ||
            (d.id !== undefined && d.id !== doc.id)
          ) {
            noncanonicalIds += 1;
            legacySchemaDifferences += 1;
          }
        } else if (domain === 'users' || domain === 'admins' || domain === 'studentPrivateState') {
          if (
            !validId(doc.id) ||
            (d.uid !== undefined && d.uid !== doc.id) ||
            (d.userId !== undefined && d.userId !== doc.id)
          ) {
            ownershipIssues += 1;
          }
          if (domain === 'admins') {
            const roleValid = typeof d.role === 'string' && VALID_ADMIN_ROLES.has(d.role);
            const statusValid =
              d.status === undefined ||
              (typeof d.status === 'string' && VALID_ADMIN_STATUSES.has(d.status));
            if (!roleValid || !statusValid) {
              malformedMemberships += 1;
            }
          }
        } else if (domain === 'opportunities') {
          if (!validId(doc.id) || (d.id !== undefined && d.id !== doc.id)) {
            inconsistentOpportunityIds += 1;
          }
        }
      }

      if (result.nextCursor === null) {
        complete = true;
        break;
      }
      if (seenCursors.has(result.nextCursor)) {
        throw new Error('Inventory cursor did not advance');
      }
      seenCursors.add(result.nextCursor);
      cursor = result.nextCursor;
    }

    reports.push({
      domain,
      count,
      ownershipIssues,
      noncanonicalIds,
      tombstones,
      duplicateApplications,
      invalidTimestamps,
      inconsistentOpportunityIds,
      malformedMemberships,
      legacySchemaDifferences,
      complete,
    });
  }

  let crossDomainDuplicateApplications = 0;
  for (const key of legacyAppKeys) {
    if (rootAppKeys.has(key)) crossDomainDuplicateApplications += 1;
  }

  return {
    mode: 'read-only' as const,
    complete: reports.every((r) => r.complete),
    reports,
    crossDomainDuplicateApplications,
  };
}

/**
 * Minimal read-only Firestore query interface accepted by the operator adapter.
 * Intentionally omits set/update/delete/create/batch/runTransaction methods so
 * the adapter is structurally incapable of writing to Firestore.
 */
export interface ReadOnlyQuerySnapshot {
  readonly docs: readonly {
    readonly id: string;
    data(): Record<string, unknown>;
  }[];
}

export interface ReadOnlyQuery {
  orderBy(field: string): ReadOnlyQuery;
  startAfter(cursor: string): ReadOnlyQuery;
  limit(n: number): ReadOnlyQuery;
  get(): Promise<ReadOnlyQuerySnapshot>;
}

export interface ReadOnlyCollectionRef extends ReadOnlyQuery {
  doc(id: string): {
    collection(subcollection: string): ReadOnlyCollectionRef;
  };
}

export interface ReadOnlyFirestoreClient {
  collection(path: string): ReadOnlyCollectionRef;
}

export interface OperatorInventoryTargetConfig {
  projectId: string;
  databaseId: string;
  expectedProjectId?: string;
  expectedDatabaseId?: string;
  pageSize?: number;
  maxPages?: number;
  dryRun?: boolean;
}

export function validateInventoryTargetConfig(config: OperatorInventoryTargetConfig): void {
  const expectedProject = config.expectedProjectId ?? EXPECTED_FIRESTORE_PROJECT_ID;
  const expectedDatabase = config.expectedDatabaseId ?? EXPECTED_FIRESTORE_DATABASE_ID;
  if (!config.projectId || config.projectId.trim() !== expectedProject) {
    throw new Error(
      `Refusing inventory: projectId "${config.projectId}" does not match expected "${expectedProject}"`
    );
  }
  if (!config.databaseId || config.databaseId.trim() !== expectedDatabase) {
    throw new Error(
      `Refusing inventory: databaseId "${config.databaseId}" does not match expected "${expectedDatabase}"`
    );
  }
  const pageSize = config.pageSize ?? 100;
  const maxPages = config.maxPages ?? 10;
  if (
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 500 ||
    !Number.isInteger(maxPages) ||
    maxPages < 1 ||
    maxPages > 100
  ) {
    throw new Error('Invalid inventory bounds');
  }
}

/**
 * Creates a bounded, strictly read-only InventoryReader over an operator-supplied
 * Firestore client. Validates project/database target identity upfront and never
 * invokes any Firestore mutation API.
 */
export function createReadOnlyFirestoreInventoryReader(
  client: ReadOnlyFirestoreClient,
  config: OperatorInventoryTargetConfig
): InventoryReader {
  validateInventoryTargetConfig(config);

  const discoveredUserIds: string[] = [];
  const discoveredUserIdSet = new Set<string>();

  return async (domain, cursor, limit) => {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new Error('Invalid inventory bounds');
    }

    if (domain === 'legacyApplications') {
      // Cursor format: "<userIndex>:<docCursor>"
      const startIndex = cursor ? Number(cursor.split(':')[0] || 0) : 0;
      if (!Number.isInteger(startIndex) || startIndex < 0) {
        throw new Error('Invalid legacyApplications inventory cursor');
      }
      const docs: InventoryDocument[] = [];
      let nextCursor: string | null = null;

      for (let i = startIndex; i < discoveredUserIds.length; i += 1) {
        const uid = discoveredUserIds[i];
        const remaining = limit - docs.length;
        if (remaining <= 0) {
          nextCursor = `${i}:`;
          break;
        }
        const docCursor = i === startIndex && cursor ? cursor.split(':').slice(1).join(':') : '';
        let query: ReadOnlyQuery = client
          .collection('users')
          .doc(uid)
          .collection('applications')
          .orderBy('__name__');
        if (docCursor) {
          query = query.startAfter(docCursor);
        }
        const snap = await query.limit(remaining + 1).get();
        const hasMoreInUser = snap.docs.length > remaining;
        const slice = hasMoreInUser ? snap.docs.slice(0, remaining) : snap.docs;
        for (const d of slice) {
          docs.push({ id: d.id, parentUid: uid, data: d.data() });
        }
        if (hasMoreInUser && slice.length > 0) {
          nextCursor = `${i}:${slice[slice.length - 1].id}`;
          break;
        }
      }
      return { documents: docs, nextCursor };
    }

    let query: ReadOnlyQuery = client.collection(domain).orderBy('__name__');
    if (cursor) {
      query = query.startAfter(cursor);
    }
    const snap = await query.limit(limit + 1).get();
    const hasMore = snap.docs.length > limit;
    const slice = hasMore ? snap.docs.slice(0, limit) : snap.docs;

    const documents: InventoryDocument[] = slice.map((d) => {
      if (domain === 'users' && validId(d.id) && !discoveredUserIdSet.has(d.id)) {
        discoveredUserIdSet.add(d.id);
        discoveredUserIds.push(d.id);
      }
      return { id: d.id, data: d.data() };
    });

    const nextCursor =
      hasMore && documents.length > 0 ? documents[documents.length - 1].id : null;
    return { documents, nextCursor };
  };
}

export async function runReadOnlyOperatorInventory(
  client: ReadOnlyFirestoreClient | null,
  config: OperatorInventoryTargetConfig
): Promise<
  | {
      mode: 'read-only';
      dryRun: true;
      executedReads: 0;
      targetValidated: true;
      domainsPlanned: readonly InventoryDomain[];
      pageSize: number;
      maxPages: number;
    }
  | (FirestoreInventorySummary & {
      dryRun: false;
      targetValidated: true;
    })
> {
  validateInventoryTargetConfig(config);
  const pageSize = config.pageSize ?? 100;
  const maxPages = config.maxPages ?? 10;

  if (config.dryRun !== false) {
    return {
      mode: 'read-only',
      dryRun: true,
      executedReads: 0,
      targetValidated: true,
      domainsPlanned: INVENTORY_DOMAINS,
      pageSize,
      maxPages,
    };
  }

  if (!client) {
    throw new Error('Read-only Firestore client required when dryRun is false');
  }

  const reader = createReadOnlyFirestoreInventoryReader(client, config);
  const summary = await inspectFirestoreInventory(reader, pageSize, maxPages);
  return {
    ...summary,
    dryRun: false,
    targetValidated: true,
  };
}

