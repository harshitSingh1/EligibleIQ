import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Firestore } from 'firebase-admin/firestore';
import {
  AdminPermission,
  AdminRole,
  ROLE_PERMISSIONS_MAP,
} from '@/lib/admin/admin-engine';
import {
  isNonPlaceholderSecret,
  loadBackendEnvConfig,
} from '@/lib/backend/config/env';
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';

export const CANONICAL_ADMIN_ROLES = [
  'super_admin',
  'admin',
  'moderator',
  'viewer',
] as const;

export type CanonicalAdminRole = (typeof CANONICAL_ADMIN_ROLES)[number];

export interface DurableAdminRoleRecord {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  status: 'active' | 'revoked';
  permissions: AdminPermission[];
  source: 'firestore' | 'supabase_postgres' | 'in_memory_test';
  provisionedVia:
    | 'legacy_migration'
    | 'super_admin_assignment'
    | 'bootstrap_migration';
  assignedByUid: string;
  assignedByEmail: string;
  assignedAt: string;
  updatedAt: string;
  revokedAt?: string;
  revokedByUid?: string;
  notes?: string;
}

export interface DurableAdminRoleAuditRecord {
  id: string;
  timestamp: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  targetUid: string;
  targetEmail: string;
  action:
    | 'ADMIN_ROLE_ASSIGNED'
    | 'ADMIN_ROLE_UPDATED'
    | 'ADMIN_ROLE_REVOKED'
    | 'LEGACY_ADMIN_MIGRATED';
  previousRole: AdminRole;
  newRole: AdminRole;
  reason: string;
}

export interface AdminRoleRegistryRepository {
  readonly backend: 'firestore' | 'supabase_postgres' | 'in_memory_test';
  getRoleByUid(uid: string): Promise<DurableAdminRoleRecord | null>;
  listRoles(): Promise<DurableAdminRoleRecord[]>;
  upsertRole(record: DurableAdminRoleRecord): Promise<void>;
  appendAuditEvent(event: DurableAdminRoleAuditRecord): Promise<void>;
  listAuditEvents(limit?: number): Promise<DurableAdminRoleAuditRecord[]>;
  commitRoleChange?(record: DurableAdminRoleRecord, event: DurableAdminRoleAuditRecord, expectedTarget: DurableAdminRoleRecord | null): Promise<void>;
}

export interface AuthoritativeAdminRoleResolution {
  role: AdminRole;
  permissions: AdminPermission[];
  record: DurableAdminRoleRecord | null;
  storageAvailable: boolean;
  failedClosed: boolean;
  source: DurableAdminRoleRecord['source'] | 'none';
  reason:
    | 'active_registry_record'
    | 'missing_registry_record'
    | 'revoked_registry_record'
    | 'unverified_email'
    | 'unauthenticated'
    | 'role_storage_unavailable'
    | 'role_storage_error';
  claimHint: AdminRole;
  claimHintIgnored: boolean;
}

export interface AdminRoleRegistryLookupOptions {
  customEnv?: Record<string, string | undefined>;
  firebaseFirestore?: Pick<Firestore, 'collection'> | null;
  roleRegistryRepository?: AdminRoleRegistryRepository | null;
}

const VALID_CANONICAL_ROLE_SET = new Set<string>(CANONICAL_ADMIN_ROLES);
const VALID_DOC_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

let testRoleRegistryOverride: AdminRoleRegistryRepository | null = null;

/**
 * Normalizes canonical and legacy DB admin role names into canonical app roles.
 * Never grants elevated privileges for unknown values.
 */
export function normalizeAdminRoleValue(rawRole: unknown): AdminRole {
  if (typeof rawRole !== 'string') return 'none';
  const normalized = rawRole.trim().toLowerCase();
  if (VALID_CANONICAL_ROLE_SET.has(normalized)) {
    return normalized as CanonicalAdminRole;
  }
  if (normalized === 'support_readonly') {
    return 'viewer';
  }
  if (normalized === 'verification_reviewer') {
    return 'moderator';
  }
  return 'none';
}

export function getPermissionsForAdminRole(role: AdminRole): AdminPermission[] {
  return [...(ROLE_PERMISSIONS_MAP[role] || [])];
}

function toPostgresAdminRole(role: CanonicalAdminRole): string {
  if (role === 'viewer') {
    return 'support_readonly';
  }
  return role;
}

function readSnapshotField(
  snap: {
    data?: () => Record<string, unknown> | undefined;
    get?: (field: string) => unknown;
    id?: string;
  },
  field: string
): unknown {
  if (typeof snap.get === 'function') {
    const val = snap.get(field);
    if (val !== undefined) return val;
  }
  if (typeof snap.data === 'function') {
    const data = snap.data();
    if (data && typeof data === 'object') {
      return data[field];
    }
  }
  return undefined;
}

function normalizeFirestoreRecord(
  docId: string,
  snap: {
    exists?: boolean;
    id?: string;
    data?: () => Record<string, unknown> | undefined;
    get?: (field: string) => unknown;
  }
): DurableAdminRoleRecord | null {
  if (!snap || snap.exists === false) return null;

  const rawUid = readSnapshotField(snap, 'uid');
  const uid =
    typeof rawUid === 'string' && rawUid.trim() ? rawUid.trim() : docId;
  if (uid !== docId) return null;
  const rawEmail = readSnapshotField(snap, 'email');
  const email =
    typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  const rawDisplayName = readSnapshotField(snap, 'displayName');
  const displayName =
    typeof rawDisplayName === 'string' && rawDisplayName.trim()
      ? rawDisplayName.trim()
      : email || uid;

  const normalizedRole = normalizeAdminRoleValue(readSnapshotField(snap, 'role'));
  const rawStatus = readSnapshotField(snap, 'status');
  const status: 'active' | 'revoked' =
    rawStatus === 'active' && normalizedRole !== 'none' ? 'active' : 'revoked';

  const nowFallback = '1970-01-01T00:00:00.000Z';
  const assignedAtRaw = readSnapshotField(snap, 'assignedAt');
  const updatedAtRaw = readSnapshotField(snap, 'updatedAt');
  const assignedByUidRaw = readSnapshotField(snap, 'assignedByUid');
  const assignedByEmailRaw = readSnapshotField(snap, 'assignedByEmail');
  const revokedAtRaw = readSnapshotField(snap, 'revokedAt');
  const revokedByUidRaw = readSnapshotField(snap, 'revokedByUid');
  const notesRaw = readSnapshotField(snap, 'notes');
  const provisionedViaRaw = readSnapshotField(snap, 'provisionedVia');

  const provisionedVia: DurableAdminRoleRecord['provisionedVia'] =
    provisionedViaRaw === 'legacy_migration' ||
    provisionedViaRaw === 'bootstrap_migration'
      ? provisionedViaRaw
      : 'super_admin_assignment';

  return {
    uid,
    email,
    displayName,
    role: normalizedRole,
    status,
    permissions:
      status === 'active' ? getPermissionsForAdminRole(normalizedRole) : [],
    source: 'firestore',
    provisionedVia,
    assignedByUid:
      typeof assignedByUidRaw === 'string' && assignedByUidRaw.trim()
        ? assignedByUidRaw.trim()
        : 'system',
    assignedByEmail:
      typeof assignedByEmailRaw === 'string' && assignedByEmailRaw.trim()
        ? assignedByEmailRaw.trim().toLowerCase()
        : '',
    assignedAt:
      typeof assignedAtRaw === 'string' && assignedAtRaw.trim()
        ? assignedAtRaw
        : nowFallback,
    updatedAt:
      typeof updatedAtRaw === 'string' && updatedAtRaw.trim()
        ? updatedAtRaw
        : nowFallback,
    revokedAt: typeof revokedAtRaw === 'string' ? revokedAtRaw : undefined,
    revokedByUid:
      typeof revokedByUidRaw === 'string' ? revokedByUidRaw : undefined,
    notes: typeof notesRaw === 'string' ? notesRaw : undefined,
  };
}

export function createFirestoreAdminRoleRepository(
  firestore: Pick<Firestore, 'collection'> & Partial<Pick<Firestore, 'runTransaction'>>
): AdminRoleRegistryRepository {
  return {
    backend: 'firestore',
    async getRoleByUid(uid: string): Promise<DurableAdminRoleRecord | null> {
      const cleanUid = uid.trim();
      if (!cleanUid || !VALID_DOC_ID_PATTERN.test(cleanUid)) {
        return null;
      }
      const snap = await firestore.collection('admins').doc(cleanUid).get();
      return normalizeFirestoreRecord(cleanUid, snap);
    },
    async listRoles(): Promise<DurableAdminRoleRecord[]> {
      const querySnap = await firestore.collection('admins').get();
      const records: DurableAdminRoleRecord[] = [];
      const docs = Array.isArray(querySnap?.docs) ? querySnap.docs : [];
      for (const docSnap of docs) {
        const docId =
          typeof docSnap.id === 'string' && docSnap.id.trim()
            ? docSnap.id.trim()
            : String(readSnapshotField(docSnap, 'uid') || '');
        const normalized = normalizeFirestoreRecord(docId, docSnap);
        if (normalized) {
          records.push(normalized);
        }
      }
      return records;
    },
    async upsertRole(record: DurableAdminRoleRecord): Promise<void> {
      const cleanUid = record.uid.trim();
      if (!VALID_DOC_ID_PATTERN.test(cleanUid)) {
        throw new Error(`Invalid admin UID format: "${record.uid}"`);
      }
      await firestore
        .collection('admins')
        .doc(cleanUid)
        .set(
          {
            uid: cleanUid,
            email: record.email.trim().toLowerCase(),
            displayName: record.displayName.trim() || record.email,
            role: record.role,
            status: record.status,
            permissions: record.permissions,
            provisionedVia: record.provisionedVia,
            assignedByUid: record.assignedByUid,
            assignedByEmail: record.assignedByEmail,
            assignedAt: record.assignedAt,
            updatedAt: record.updatedAt,
            ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
            ...(record.revokedByUid
              ? { revokedByUid: record.revokedByUid }
              : {}),
            ...(record.notes ? { notes: record.notes } : {}),
          },
          { merge: false }
        );
    },
    async appendAuditEvent(event: DurableAdminRoleAuditRecord): Promise<void> {
      await firestore.collection('adminAuditLogs').doc(event.id).set({
        id: event.id,
        timestamp: event.timestamp,
        actorUid: event.actorUid,
        actorEmail: event.actorEmail,
        actorRole: event.actorRole,
        action: event.action,
        targetEntityType: 'role',
        targetEntityId: event.targetUid,
        targetLabel: `${event.targetEmail} (${event.newRole})`,
        targetUid: event.targetUid,
        targetEmail: event.targetEmail,
        previousState: event.previousRole,
        newState: event.newRole,
        previousRole: event.previousRole,
        newRole: event.newRole,
        reason: event.reason,
      });
    },
    async commitRoleChange(record, event, expectedTarget) {
      if (!firestore.runTransaction) throw new Error('Atomic role persistence unavailable');
      await firestore.runTransaction(async (tx) => {
        const collection = firestore.collection('admins');
        const snapshot = await tx.get(collection);
        const records = snapshot.docs.map((doc) => normalizeFirestoreRecord(doc.id, doc)).filter((r): r is DurableAdminRoleRecord => r !== null);
        const cleanUid = record.uid;
        const target = records.find((r) => r.uid === cleanUid) ?? null;
        // Serialize every role mutation against the authoritative registry.
        if (JSON.stringify(target) !== JSON.stringify(expectedTarget)) throw new Error('Role changed concurrently');
        if (event.action === 'LEGACY_ADMIN_MIGRATED') {
          if (target) throw new Error('Existing role cannot be overwritten by migration');
        } else {
          const actor = records.find((r) => r.uid === event.actorUid);
          if (!actor || actor.status !== 'active' || actor.role !== 'super_admin' || actor.uid === cleanUid) throw new Error('Actor no longer authorized');
        }
        if (record.status === 'active' && records.some((r) => r.uid !== cleanUid && r.status === 'active' && r.email === record.email)) throw new Error('Duplicate active admin email');
        if (target?.status === 'active' && target.role === 'super_admin' && (record.status !== 'active' || record.role !== 'super_admin') && records.filter((r) => r.status === 'active' && r.role === 'super_admin').length <= 1) throw new Error('Cannot remove last Super Admin');
        tx.set(collection.doc(cleanUid), {
            uid: cleanUid,
            email: record.email.trim().toLowerCase(),
            displayName: record.displayName.trim() || record.email,
            role: record.role,
            status: record.status,
            permissions: record.permissions,
            provisionedVia: record.provisionedVia,
            assignedByUid: record.assignedByUid,
            assignedByEmail: record.assignedByEmail,
            assignedAt: record.assignedAt,
            updatedAt: record.updatedAt,
            ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
            ...(record.revokedByUid
              ? { revokedByUid: record.revokedByUid }
              : {}),
            ...(record.notes ? { notes: record.notes } : {}),
          });
        tx.create(firestore.collection('adminAuditLogs').doc(event.id), {
        id: event.id,
        timestamp: event.timestamp,
        actorUid: event.actorUid,
        actorEmail: event.actorEmail,
        actorRole: event.actorRole,
        action: event.action,
        targetEntityType: 'role',
        targetEntityId: event.targetUid,
        targetLabel: `${event.targetEmail} (${event.newRole})`,
        targetUid: event.targetUid,
        targetEmail: event.targetEmail,
        previousState: event.previousRole,
        newState: event.newRole,
        previousRole: event.previousRole,
        newRole: event.newRole,
        reason: event.reason,
      });
      });
    },
    async listAuditEvents(limit = 50): Promise<DurableAdminRoleAuditRecord[]> {
      const snap = await firestore.collection('adminAuditLogs').get();
      const events: DurableAdminRoleAuditRecord[] = [];
      const docs = Array.isArray(snap?.docs) ? snap.docs : [];
      for (const docSnap of docs) {
        const entityType = readSnapshotField(docSnap, 'targetEntityType');
        const actionRaw = readSnapshotField(docSnap, 'action');
        const isRoleEvent =
          entityType === 'role' ||
          actionRaw === 'ADMIN_ROLE_ASSIGNED' ||
          actionRaw === 'ADMIN_ROLE_UPDATED' ||
          actionRaw === 'ADMIN_ROLE_REVOKED' ||
          actionRaw === 'LEGACY_ADMIN_MIGRATED';
        if (!isRoleEvent) continue;
        events.push({
          id: String(readSnapshotField(docSnap, 'id') || docSnap.id || ''),
          timestamp: String(readSnapshotField(docSnap, 'timestamp') || ''),
          actorUid: String(readSnapshotField(docSnap, 'actorUid') || ''),
          actorEmail: String(readSnapshotField(docSnap, 'actorEmail') || ''),
          actorRole: normalizeAdminRoleValue(
            readSnapshotField(docSnap, 'actorRole')
          ),
          targetUid: String(
            readSnapshotField(docSnap, 'targetUid') ||
              readSnapshotField(docSnap, 'targetEntityId') ||
              ''
          ),
          targetEmail: String(
            readSnapshotField(docSnap, 'targetEmail') || ''
          ),
          action:
            actionRaw === 'ADMIN_ROLE_REVOKED' ||
            actionRaw === 'ADMIN_ROLE_UPDATED' ||
            actionRaw === 'LEGACY_ADMIN_MIGRATED'
              ? actionRaw
              : 'ADMIN_ROLE_ASSIGNED',
          previousRole: normalizeAdminRoleValue(
            readSnapshotField(docSnap, 'previousRole') ??
              readSnapshotField(docSnap, 'previousState')
          ),
          newRole: normalizeAdminRoleValue(
            readSnapshotField(docSnap, 'newRole') ??
              readSnapshotField(docSnap, 'newState')
          ),
          reason: String(readSnapshotField(docSnap, 'reason') || ''),
        });
      }
      return events
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, Math.max(1, limit));
    },
  };
}

interface PlatformAdminDbRow {
  id?: string;
  firebase_uid: string;
  email: string;
  admin_role: string;
  status: string;
  permissions?: unknown;
  granted_by_uid?: string | null;
  granted_at?: string | null;
  revoked_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function normalizePlatformAdminRow(
  row: PlatformAdminDbRow
): DurableAdminRoleRecord {
  const role = normalizeAdminRoleValue(row.admin_role);
  const status: 'active' | 'revoked' =
    row.status === 'active' && role !== 'none' ? 'active' : 'revoked';
  const assignedAt =
    row.granted_at || row.created_at || '1970-01-01T00:00:00.000Z';
  const updatedAt = row.updated_at || assignedAt;

  return {
    uid: row.firebase_uid,
    email: (row.email || '').trim().toLowerCase(),
    displayName: (row.email || '').trim().toLowerCase() || row.firebase_uid,
    role,
    status,
    permissions: status === 'active' ? getPermissionsForAdminRole(role) : [],
    source: 'supabase_postgres',
    provisionedVia: 'super_admin_assignment',
    assignedByUid: row.granted_by_uid || 'system',
    assignedByEmail: '',
    assignedAt,
    updatedAt,
    revokedAt: row.revoked_at || undefined,
  };
}

export function createSupabasePlatformAdminsRepository(
  supabase: SupabaseClient
): AdminRoleRegistryRepository {
  return {
    backend: 'supabase_postgres',
    async getRoleByUid(uid: string): Promise<DurableAdminRoleRecord | null> {
      const cleanUid = uid.trim();
      if (!cleanUid) return null;
      const { data, error } = await supabase
        .from('platform_admins')
        .select(
          'id, firebase_uid, email, admin_role, status, permissions, granted_by_uid, granted_at, revoked_at, created_at, updated_at'
        )
        .eq('firebase_uid', cleanUid)
        .maybeSingle();
      if (error) {
        throw new Error(
          `Supabase platform_admins lookup failed: ${error.message}`
        );
      }
      if (!data) return null;
      return normalizePlatformAdminRow(data as PlatformAdminDbRow);
    },
    async listRoles(): Promise<DurableAdminRoleRecord[]> {
      const { data, error } = await supabase
        .from('platform_admins')
        .select(
          'id, firebase_uid, email, admin_role, status, permissions, granted_by_uid, granted_at, revoked_at, created_at, updated_at'
        )
        .order('updated_at', { ascending: false });
      if (error) {
        throw new Error(
          `Supabase platform_admins list failed: ${error.message}`
        );
      }
      return (data || []).map((row) =>
        normalizePlatformAdminRow(row as PlatformAdminDbRow)
      );
    },
    async upsertRole(record: DurableAdminRoleRecord): Promise<void> {
      const cleanUid = record.uid.trim();
      if (!VALID_DOC_ID_PATTERN.test(cleanUid)) {
        throw new Error(`Invalid admin UID format: "${record.uid}"`);
      }
      const dbRole =
        record.role !== 'none'
          ? toPostgresAdminRole(record.role as CanonicalAdminRole)
          : 'support_readonly';
      const { error } = await supabase.from('platform_admins').upsert(
        {
          id: cleanUid,
          firebase_uid: cleanUid,
          email: record.email.trim().toLowerCase(),
          admin_role: dbRole,
          status: record.status,
          permissions: record.permissions,
          granted_by_uid: record.assignedByUid,
          granted_at: record.assignedAt,
          revoked_at: record.status === 'revoked' ? record.revokedAt || record.updatedAt : null,
          updated_at: record.updatedAt,
        },
        { onConflict: 'firebase_uid' }
      );
      if (error) {
        throw new Error(
          `Supabase platform_admins upsert failed: ${error.message}`
        );
      }
    },
    async appendAuditEvent(event: DurableAdminRoleAuditRecord): Promise<void> {
      const { error } = await supabase.from('admin_audit_events').insert({
        id: event.id,
        actor_uid: event.actorUid,
        actor_email: event.actorEmail,
        actor_role: event.actorRole,
        action: event.action,
        target_type: 'role',
        target_id: event.targetUid,
        reason: event.reason,
        before_state: { role: event.previousRole },
        after_state: { role: event.newRole, email: event.targetEmail },
        metadata: { targetEmail: event.targetEmail },
        created_at: event.timestamp,
      });
      if (error) {
        throw new Error(
          `Supabase admin_audit_events insert failed: ${error.message}`
        );
      }
    },
    async listAuditEvents(limit = 50): Promise<DurableAdminRoleAuditRecord[]> {
      const { data, error } = await supabase
        .from('admin_audit_events')
        .select(
          'id, actor_uid, actor_email, actor_role, action, target_type, target_id, reason, before_state, after_state, metadata, created_at'
        )
        .eq('target_type', 'role')
        .order('created_at', { ascending: false })
        .limit(Math.max(1, limit));
      if (error) {
        throw new Error(
          `Supabase admin_audit_events list failed: ${error.message}`
        );
      }
      return (data || []).map((row) => {
        const beforeState = (row.before_state || {}) as Record<string, unknown>;
        const afterState = (row.after_state || {}) as Record<string, unknown>;
        const metadata = (row.metadata || {}) as Record<string, unknown>;
        const actionRaw = row.action;
        return {
          id: String(row.id || ''),
          timestamp: String(row.created_at || ''),
          actorUid: String(row.actor_uid || ''),
          actorEmail: String(row.actor_email || ''),
          actorRole: normalizeAdminRoleValue(row.actor_role),
          targetUid: String(row.target_id || ''),
          targetEmail: String(
            metadata.targetEmail || afterState.email || ''
          ),
          action:
            actionRaw === 'ADMIN_ROLE_REVOKED' ||
            actionRaw === 'ADMIN_ROLE_UPDATED' ||
            actionRaw === 'LEGACY_ADMIN_MIGRATED'
              ? actionRaw
              : 'ADMIN_ROLE_ASSIGNED',
          previousRole: normalizeAdminRoleValue(beforeState.role),
          newRole: normalizeAdminRoleValue(afterState.role),
          reason: String(row.reason || ''),
        };
      });
    },
  };
}

/**
 * Isolated deterministic in-memory repository strictly for unit/API route tests
 * (`NODE_ENV === 'test'`). Never selected in production or development runtime.
 */
export function createInMemoryAdminRoleRepositoryForTesting(
  initialRecords: DurableAdminRoleRecord[] = [],
  initialAuditEvents: DurableAdminRoleAuditRecord[] = []
): AdminRoleRegistryRepository {
  const roles = new Map<string, DurableAdminRoleRecord>();
  const auditEvents: DurableAdminRoleAuditRecord[] = [...initialAuditEvents];
  for (const rec of initialRecords) {
    roles.set(rec.uid, {
      ...rec,
      permissions:
        rec.status === 'active' ? getPermissionsForAdminRole(rec.role) : [],
    });
  }

  return {
    backend: 'in_memory_test',
    async getRoleByUid(uid: string): Promise<DurableAdminRoleRecord | null> {
      const rec = roles.get(uid.trim());
      return rec ? { ...rec, permissions: [...rec.permissions] } : null;
    },
    async listRoles(): Promise<DurableAdminRoleRecord[]> {
      return Array.from(roles.values()).map((r) => ({
        ...r,
        permissions: [...r.permissions],
      }));
    },
    async upsertRole(record: DurableAdminRoleRecord): Promise<void> {
      roles.set(record.uid.trim(), {
        ...record,
        source: 'in_memory_test',
        permissions:
          record.status === 'active'
            ? getPermissionsForAdminRole(record.role)
            : [],
      });
    },
    async appendAuditEvent(event: DurableAdminRoleAuditRecord): Promise<void> {
      auditEvents.unshift({ ...event });
    },
    async listAuditEvents(limit = 50): Promise<DurableAdminRoleAuditRecord[]> {
      return auditEvents.slice(0, Math.max(1, limit)).map((e) => ({ ...e }));
    },
  };
}

export function setAdminRoleRegistryOverrideForTesting(
  repository: AdminRoleRegistryRepository | null
): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      'setAdminRoleRegistryOverrideForTesting cannot be called outside NODE_ENV=test.'
    );
  }
  testRoleRegistryOverride = repository;
}

function createSupabaseServiceRoleClient(
  customEnv?: Record<string, string | undefined>
): SupabaseClient | null {
  const env = customEnv ?? process.env;
  const report = loadBackendEnvConfig(env);
  const url = report.config.supabase.url ?? undefined;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!isNonPlaceholderSecret(url) || !isNonPlaceholderSecret(serviceRoleKey)) {
    return null;
  }
  return createClient(url!.trim(), serviceRoleKey!.trim(), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Resolves the configured durable Admin Role Registry repository.
 * Fails closed (`null`) if no authoritative durable backing store is available.
 * Never returns in-memory or client-storage fallbacks in production.
 */
export function getConfiguredAdminRoleRepository(
  options?: AdminRoleRegistryLookupOptions
): AdminRoleRegistryRepository | null {
  if (options?.roleRegistryRepository !== undefined) {
    return options.roleRegistryRepository;
  }

  if (options?.firebaseFirestore !== undefined) {
    return options.firebaseFirestore
      ? createFirestoreAdminRoleRepository(options.firebaseFirestore)
      : null;
  }

  if (process.env.NODE_ENV === 'test' && testRoleRegistryOverride) {
    return testRoleRegistryOverride;
  }

  const firestore = getFirebaseAdminFirestore(options?.customEnv);
  if (firestore) {
    return createFirestoreAdminRoleRepository(firestore);
  }

  // Never switch authority implicitly when Firebase is unconfigured. A relational
  // cutover requires an explicit migration and matching security policies.
  if ((options?.customEnv ?? process.env).ADMIN_ROLE_REGISTRY_BACKEND === 'supabase_postgres') {
    // Read-only until a transactional role mutation RPC and rules cutover exist.
    const supabase = createSupabaseServiceRoleClient(options?.customEnv);
    if (supabase) return createSupabasePlatformAdminsRepository(supabase);
  }

  return null;
}

/**
 * Resolves an authenticated user's administrative role from the authoritative
 * durable role registry.
 *
 * Security guarantees:
 * - Unverified emails and unauthenticated requests ALWAYS return `'none'`.
 * - Verified custom claims (`signedFirebaseCustomClaim`) are strictly non-authoritative hints;
 *   they can NEVER bypass a revoked or missing durable role record.
 * - Unavailable or failing role storage FAILS CLOSED (`'none'`).
 */
export async function resolveAuthoritativeAdminRole(params: {
  uid: string | null | undefined;
  emailVerified: boolean;
  customClaimHint?: unknown;
  options?: AdminRoleRegistryLookupOptions;
}): Promise<AuthoritativeAdminRoleResolution> {
  const claimHint = normalizeAdminRoleValue(params.customClaimHint);
  const cleanUid = typeof params.uid === 'string' ? params.uid.trim() : '';

  if (!cleanUid) {
    return {
      role: 'none',
      permissions: [],
      record: null,
      storageAvailable: true,
      failedClosed: false,
      source: 'none',
      reason: 'unauthenticated',
      claimHint,
      claimHintIgnored: claimHint !== 'none',
    };
  }

  if (!params.emailVerified) {
    return {
      role: 'none',
      permissions: [],
      record: null,
      storageAvailable: true,
      failedClosed: false,
      source: 'none',
      reason: 'unverified_email',
      claimHint,
      claimHintIgnored: claimHint !== 'none',
    };
  }

  const repository = getConfiguredAdminRoleRepository(params.options);
  if (!repository) {
    return {
      role: 'none',
      permissions: [],
      record: null,
      storageAvailable: false,
      failedClosed: true,
      source: 'none',
      reason: 'role_storage_unavailable',
      claimHint,
      claimHintIgnored: claimHint !== 'none',
    };
  }

  try {
    const record = await repository.getRoleByUid(cleanUid);
    if (!record) {
      return {
        role: 'none',
        permissions: [],
        record: null,
        storageAvailable: true,
        failedClosed: false,
        source: repository.backend,
        reason: 'missing_registry_record',
        claimHint,
        claimHintIgnored: claimHint !== 'none',
      };
    }

    if (record.uid !== cleanUid || record.status !== 'active' || record.role === 'none') {
      return {
        role: 'none',
        permissions: [],
        record,
        storageAvailable: true,
        failedClosed: false,
        source: record.source,
        reason: 'revoked_registry_record',
        claimHint,
        claimHintIgnored: claimHint !== 'none',
      };
    }

    return {
      role: record.role,
      permissions: getPermissionsForAdminRole(record.role),
      record,
      storageAvailable: true,
      failedClosed: false,
      source: record.source,
      reason: 'active_registry_record',
      claimHint,
      claimHintIgnored: claimHint !== 'none' && claimHint !== record.role,
    };
  } catch {
    return {
      role: 'none',
      permissions: [],
      record: null,
      storageAvailable: false,
      failedClosed: true,
      source: 'none',
      reason: 'role_storage_error',
      claimHint,
      claimHintIgnored: claimHint !== 'none',
    };
  }
}

export async function listDurableAdminRoles(
  options?: AdminRoleRegistryLookupOptions
): Promise<
  | {
      ok: true;
      backend: AdminRoleRegistryRepository['backend'];
      roles: DurableAdminRoleRecord[];
      auditEvents: DurableAdminRoleAuditRecord[];
    }
  | {
      ok: false;
      errorCode: 'ROLE_STORAGE_UNAVAILABLE';
      message: string;
    }
> {
  const repository = getConfiguredAdminRoleRepository(options);
  if (!repository) {
    return {
      ok: false,
      errorCode: 'ROLE_STORAGE_UNAVAILABLE',
      message:
        'Administrative role registry storage is unavailable. Failing closed.',
    };
  }

  try {
    const [roles, auditEvents] = await Promise.all([
      repository.listRoles(),
      repository.listAuditEvents(100),
    ]);
    return {
      ok: true,
      backend: repository.backend,
      roles,
      auditEvents,
    };
  } catch (error) {
    return {
      ok: false,
      errorCode: 'ROLE_STORAGE_UNAVAILABLE',
      message:
        error instanceof Error
          ? `Administrative role registry query failed: ${error.message}`
          : 'Administrative role registry query failed.',
    };
  }
}

export async function mutateDurableAdminRole(params: {
  actor: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    adminRole?: AdminRole;
  };
  targetUid: string;
  targetEmail: string;
  targetDisplayName?: string;
  newRole: AdminRole;
  reason: string;
  nowIso?: string;
  options?: AdminRoleRegistryLookupOptions;
}): Promise<
  | {
      ok: true;
      record: DurableAdminRoleRecord;
      audit: DurableAdminRoleAuditRecord;
    }
  | {
      ok: false;
      statusCode: 400 | 403 | 409 | 500 | 503;
      errorCode:
        | 'FORBIDDEN'
        | 'VALIDATION_ERROR'
        | 'CONFLICT'
        | 'ROLE_STORAGE_UNAVAILABLE'
        | 'ROLE_PERSISTENCE_FAILED';
      message: string;
    }
> {
  const repository = getConfiguredAdminRoleRepository(params.options);
  if (!repository) {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'ROLE_STORAGE_UNAVAILABLE',
      message:
        'Administrative role registry storage is unavailable. Role change rejected.',
    };
  }

  if (!params.actor.emailVerified || !params.actor.uid.trim()) {
    return {
      ok: false,
      statusCode: 403,
      errorCode: 'FORBIDDEN',
      message: 'Verified administrative authentication is required.',
    };
  }

  // Always re-verify the actor's authoritative role in durable storage before mutating roles.
  let actorRecord: DurableAdminRoleRecord | null = null;
  let allRecords: DurableAdminRoleRecord[] = [];
  try {
    actorRecord = await repository.getRoleByUid(params.actor.uid.trim());
    allRecords = await repository.listRoles();
  } catch {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'ROLE_STORAGE_UNAVAILABLE',
      message:
        'Failed to query authoritative administrative role registry. Failing closed.',
    };
  }

  if (
    !actorRecord ||
    actorRecord.status !== 'active' ||
    actorRecord.role !== 'super_admin'
  ) {
    return {
      ok: false,
      statusCode: 403,
      errorCode: 'FORBIDDEN',
      message:
        'Only an active Super Admin present in the authoritative role registry can assign or revoke roles.',
    };
  }

  const targetUid = params.targetUid.trim();
  const targetEmail = params.targetEmail.trim().toLowerCase();
  if (!targetUid || !VALID_DOC_ID_PATTERN.test(targetUid)) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
      message:
        'A valid canonical target UID (alphanumeric, "_" or "-", max 128 chars) is required.',
    };
  }
  if (!targetEmail || !targetEmail.includes('@')) {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
      message: 'A valid target email address is required.',
    };
  }

  const normalizedNewRole =
    params.newRole === 'none' ? 'none' : normalizeAdminRoleValue(params.newRole);
  if (params.newRole !== 'none' && normalizedNewRole === 'none') {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
      message: `Unsupported admin role "${String(params.newRole)}".`,
    };
  }

  const actorEmail = (params.actor.email || actorRecord.email || '')
    .trim()
    .toLowerCase();
  if (
    actorRecord.uid === targetUid ||
    (actorEmail && actorEmail === targetEmail)
  ) {
    return {
      ok: false,
      statusCode: 403,
      errorCode: 'FORBIDDEN',
      message:
        'Security policy violation: Administrators cannot modify or revoke their own role.',
    };
  }

  const conflictingEmailRecord = allRecords.find(
    (r) =>
      r.uid !== targetUid &&
      r.email.trim().toLowerCase() === targetEmail &&
      r.status === 'active'
  );
  if (conflictingEmailRecord) {
    return {
      ok: false,
      statusCode: 409,
      errorCode: 'CONFLICT',
      message: `Email ${targetEmail} is already assigned to another active admin UID (${conflictingEmailRecord.uid}).`,
    };
  }

  const existingTarget = allRecords.find((r) => r.uid === targetUid) ?? null;
  // Resolve grants against the provider, not an email or UID supplied by a browser.
  if (normalizedNewRole !== 'none' && repository.backend !== 'in_memory_test') {
    try {
      const auth = getFirebaseAdminAuth(params.options?.customEnv);
      if (!auth) throw new Error('Provider not configured');
      const user = await auth.getUser(targetUid);
      if (user.disabled || !user.emailVerified || user.email?.trim().toLowerCase() !== targetEmail) {
        return { ok: false, statusCode: 400, errorCode: 'VALIDATION_ERROR', message: 'Target must be an active verified Firebase identity matching the email.' };
      }
    } catch {
      return { ok: false, statusCode: 503, errorCode: 'ROLE_STORAGE_UNAVAILABLE', message: 'Unable to verify target identity; role change rejected.' };
    }
  }
  const previousRole: AdminRole =
    existingTarget && existingTarget.status === 'active'
      ? existingTarget.role
      : 'none';

  // Protect ANY last active Super Admin from demotion or revocation
  if (previousRole === 'super_admin' && normalizedNewRole !== 'super_admin') {
    const activeSuperAdmins = allRecords.filter(
      (r) => r.status === 'active' && r.role === 'super_admin'
    );
    if (activeSuperAdmins.length <= 1) {
      return {
        ok: false,
        statusCode: 409,
        errorCode: 'CONFLICT',
        message:
          'Cannot revoke or demote the last active Super Admin. Assign another active Super Admin first.',
      };
    }
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const auditAction: DurableAdminRoleAuditRecord['action'] =
    normalizedNewRole === 'none'
      ? 'ADMIN_ROLE_REVOKED'
      : previousRole === 'none'
        ? 'ADMIN_ROLE_ASSIGNED'
        : 'ADMIN_ROLE_UPDATED';

  const nextRecord: DurableAdminRoleRecord =
    normalizedNewRole === 'none'
      ? {
          uid: targetUid,
          email: targetEmail,
          displayName:
            params.targetDisplayName?.trim() ||
            existingTarget?.displayName ||
            targetEmail,
          role: existingTarget?.role && existingTarget.role !== 'none'
            ? existingTarget.role
            : 'viewer',
          status: 'revoked',
          permissions: [],
          source: repository.backend,
          provisionedVia:
            existingTarget?.provisionedVia || 'super_admin_assignment',
          assignedByUid: existingTarget?.assignedByUid || actorRecord.uid,
          assignedByEmail: existingTarget?.assignedByEmail || actorEmail,
          assignedAt: existingTarget?.assignedAt || nowIso,
          updatedAt: nowIso,
          revokedAt: nowIso,
          revokedByUid: actorRecord.uid,
          notes:
            params.reason.trim() ||
            existingTarget?.notes ||
            'Administrative privileges revoked.',
        }
      : {
          uid: targetUid,
          email: targetEmail,
          displayName:
            params.targetDisplayName?.trim() ||
            existingTarget?.displayName ||
            targetEmail,
          role: normalizedNewRole,
          status: 'active',
          permissions: getPermissionsForAdminRole(normalizedNewRole),
          source: repository.backend,
          provisionedVia:
            existingTarget?.provisionedVia || 'super_admin_assignment',
          assignedByUid: actorRecord.uid,
          assignedByEmail: actorEmail,
          assignedAt: existingTarget?.assignedAt || nowIso,
          updatedAt: nowIso,
          notes: params.reason.trim() || undefined,
        };

  const auditEvent: DurableAdminRoleAuditRecord = {
    id: `adm_role_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: nowIso,
    actorUid: actorRecord.uid,
    actorEmail: actorEmail || actorRecord.uid,
    actorRole: 'super_admin',
    targetUid,
    targetEmail,
    action: auditAction,
    previousRole,
    newRole: normalizedNewRole,
    reason:
      params.reason.trim() ||
      (normalizedNewRole === 'none'
        ? 'Administrative privileges revoked by Super Admin.'
        : `Assigned ${normalizedNewRole} role by Super Admin.`),
  };

  try {
    if (repository.commitRoleChange) await repository.commitRoleChange(nextRecord, auditEvent, existingTarget);
    else if (process.env.NODE_ENV === 'test' && repository.backend === 'in_memory_test') {
      await repository.upsertRole(nextRecord);
      await repository.appendAuditEvent(auditEvent);
    } else throw new Error('Atomic role mutation is not configured');
  } catch {
    return {
      ok: false,
      statusCode: 500,
      errorCode: 'ROLE_PERSISTENCE_FAILED',
      message: 'Atomic role change failed or conflicted; refresh the registry before retrying.',
    };
  }

  return {
    ok: true,
    record: nextRecord,
    audit: auditEvent,
  };
}

export interface LegacyAdminMigrationCandidate {
  uid: string;
  email: string;
  displayName?: string;
  role: CanonicalAdminRole;
  emailVerified: boolean;
  notes?: string;
}

export interface LegacyAdminMigrationEntryResult {
  uid: string;
  email: string;
  role: CanonicalAdminRole;
  outcome:
    | 'would_migrate'
    | 'migrated'
    | 'skipped_existing_active'
    | 'skipped_existing_revoked'
    | 'rejected_invalid_candidate';
  reason: string;
}

export interface LegacyAdminMigrationResult {
  ok: boolean;
  mode: 'dry_run' | 'apply';
  backend: AdminRoleRegistryRepository['backend'] | 'none';
  errorCode?: 'ROLE_STORAGE_UNAVAILABLE' | 'ROLE_PERSISTENCE_FAILED';
  message: string;
  entries: LegacyAdminMigrationEntryResult[];
}

/**
 * Non-destructive, idempotent migration helper to preserve legitimate legacy
 * administrators in the canonical durable role registry without revoking or
 * overwriting existing active or revoked assignments. Defaults to `dry_run`.
 */
export async function migrateLegacyAdminsToCanonicalRegistry(params: {
  candidates: LegacyAdminMigrationCandidate[];
  mode?: 'dry_run' | 'apply';
  actorUid?: string;
  actorEmail?: string;
  nowIso?: string;
  options?: AdminRoleRegistryLookupOptions;
}): Promise<LegacyAdminMigrationResult> {
  const mode = params.mode || 'dry_run';
  const repository = getConfiguredAdminRoleRepository(params.options);
  if (!repository) {
    return {
      ok: false,
      mode,
      backend: 'none',
      errorCode: 'ROLE_STORAGE_UNAVAILABLE',
      message:
        'Administrative role registry storage is unavailable. Legacy migration aborted safely.',
      entries: [],
    };
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const entries: LegacyAdminMigrationEntryResult[] = [];

  for (const candidate of params.candidates) {
    const cleanUid = (candidate.uid || '').trim();
    const cleanEmail = (candidate.email || '').trim().toLowerCase();
    const normalizedRole = normalizeAdminRoleValue(candidate.role);

    if (
      !cleanUid ||
      !VALID_DOC_ID_PATTERN.test(cleanUid) ||
      !cleanEmail.includes('@') ||
      !candidate.emailVerified ||
      normalizedRole === 'none'
    ) {
      entries.push({
        uid: cleanUid,
        email: cleanEmail,
        role: candidate.role,
        outcome: 'rejected_invalid_candidate',
        reason:
          'Candidate requires a valid UID, verified email, and canonical admin role.',
      });
      continue;
    }

    let existing: DurableAdminRoleRecord | null = null;
    try {
      existing = await repository.getRoleByUid(cleanUid);
    } catch {
      return {
        ok: false,
        mode,
        backend: repository.backend,
        errorCode: 'ROLE_STORAGE_UNAVAILABLE',
        message: 'Role storage failed while inspecting existing admin records.',
        entries,
      };
    }

    if (existing?.status === 'revoked') {
      entries.push({
        uid: cleanUid,
        email: cleanEmail,
        role: normalizedRole,
        outcome: 'skipped_existing_revoked',
        reason:
          'Existing record is explicitly revoked; migration never overrides revocations.',
      });
      continue;
    }

    if (existing?.status === 'active') {
      entries.push({
        uid: cleanUid,
        email: cleanEmail,
        role: normalizedRole,
        outcome: 'skipped_existing_active',
        reason: `Active canonical record already exists with role "${existing.role}".`,
      });
      continue;
    }

    if (mode === 'dry_run') {
      entries.push({
        uid: cleanUid,
        email: cleanEmail,
        role: normalizedRole,
        outcome: 'would_migrate',
        reason: `Eligible for non-destructive migration to durable role "${normalizedRole}".`,
      });
      continue;
    }

    const migratedRecord: DurableAdminRoleRecord = {
      uid: cleanUid,
      email: cleanEmail,
      displayName: candidate.displayName?.trim() || cleanEmail,
      role: normalizedRole,
      status: 'active',
      permissions: getPermissionsForAdminRole(normalizedRole),
      source: repository.backend,
      provisionedVia: 'legacy_migration',
      assignedByUid: params.actorUid || 'legacy_migration_script',
      assignedByEmail: params.actorEmail || 'migration@eligibleiq.in',
      assignedAt: nowIso,
      updatedAt: nowIso,
      notes:
        candidate.notes ||
        'Migrated from legacy bootstrap configuration into durable canonical role registry.',
    };

    try {
      const audit: DurableAdminRoleAuditRecord = {
        id: `adm_mig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        timestamp: nowIso,
        actorUid: params.actorUid || 'legacy_migration_script',
        actorEmail: params.actorEmail || 'migration@eligibleiq.in',
        actorRole: 'super_admin',
        targetUid: cleanUid,
        targetEmail: cleanEmail,
        action: 'LEGACY_ADMIN_MIGRATED',
        previousRole: 'none',
        newRole: normalizedRole,
        reason: migratedRecord.notes || 'Legacy admin migrated cleanly.',
      };
      if (repository.backend !== 'in_memory_test') {
        const auth = getFirebaseAdminAuth(params.options?.customEnv);
        if (!auth) throw new Error('Firebase Auth unavailable');
        const user = await auth.getUser(cleanUid);
        if (user.disabled || !user.emailVerified || user.email?.trim().toLowerCase() !== cleanEmail) throw new Error('Candidate identity not verified');
      }
      if (repository.commitRoleChange) await repository.commitRoleChange(migratedRecord, audit, null);
      else if (process.env.NODE_ENV === 'test' && repository.backend === 'in_memory_test') {
        await repository.upsertRole(migratedRecord);
        await repository.appendAuditEvent(audit);
      } else throw new Error('Atomic role migration is not configured');
      entries.push({
        uid: cleanUid,
        email: cleanEmail,
        role: normalizedRole,
        outcome: 'migrated',
        reason: 'Migrated cleanly into canonical durable role registry.',
      });
    } catch (error) {
      return {
        ok: false,
        mode,
        backend: repository.backend,
        errorCode: 'ROLE_PERSISTENCE_FAILED',
        message:
          error instanceof Error
            ? `Legacy admin migration write failed: ${error.message}`
            : 'Legacy admin migration write failed.',
        entries,
      };
    }
  }

  return {
    ok: true,
    mode,
    backend: repository.backend,
    message:
      mode === 'dry_run'
        ? 'Dry-run completed without mutating durable role storage.'
        : 'Legacy admin migration applied cleanly.',
    entries,
  };
}
