import {createServerSupabaseClient} from '@/lib/database/supabase-server';
import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { FieldPath } from 'firebase-admin/firestore';
import type { UserRecord } from 'firebase-admin/auth';
import { hasAdminPermission } from '@/lib/admin/admin-engine';
import {
  generateRequestId,
  getFirebaseAdminAuth,
  getFirebaseAdminFirestore,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { isTenantId } from '@/lib/backend/auth/organization-access';
import {
  ACCOUNT_DELETION_JOBS_COLLECTION,
  checkAdminSuperAdminProtection,
  inspectAccountDeletionBlockingReasons,
  type AccountDeletionJobDocument,
} from '@/lib/backend/services/account-deletion-service';

const DEFAULT_PAGE_SIZE = 15;
const MAX_PAGE_SIZE = 25;

export type AdminStudentLifecycleStatus =
  | 'active'
  | 'restricted'
  | 'deletion_requested'
  | 'deletion_blocked'
  | 'deletion_completed'
  | 'unverified';

export interface AuthorizedStudentDirectoryRecord {
  uid: string;
  displayName: string;
  email: string | null;
  emailVerified: boolean;
  registeredAt: string | null;
  lastSignInAt: string | null;
  lifecycleStatus: AdminStudentLifecycleStatus;
  disabled: boolean;
  authProviders: string[];
  restrictionReason: string | null;
  restrictedAt: string | null;
  restrictedByEmail: string | null;
  deletionRequest: {
    status: AccountDeletionJobDocument['status'];
    blockingReason: string | null;
    requestedAt: string | null;
    updatedAt: string | null;
  } | null;
  activeAdminRole: string | null;
  organizationMembershipCount: number | null;
  recordSource: 'firebase_auth_and_firestore' | 'firebase_auth_only' | 'firestore_only';
}

function clampPageSize(raw: string | null): number {
  const parsed = Number.parseInt(raw || '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(parsed, MAX_PAGE_SIZE);
}

function toIso(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? value.trim() : new Date(ms).toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return new Date(value).toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function deriveLifecycleStatus(params: {
  disabled: boolean;
  emailVerified: boolean;
  firestoreStatus?: string | null;
  deletionJob?: AccountDeletionJobDocument | null;
}): AdminStudentLifecycleStatus {
  if (params.deletionJob) {
    if (params.deletionJob.status === 'completed') return 'deletion_completed';
    if (params.deletionJob.status === 'blocked') return 'deletion_blocked';
    if (
      params.deletionJob.status === 'pending' ||
      params.deletionJob.status === 'in_progress'
    ) {
      return 'deletion_requested';
    }
  }
  if (params.disabled || params.firestoreStatus === 'restricted') {
    return 'restricted';
  }
  if (!params.emailVerified) {
    return 'unverified';
  }
  return 'active';
}

/**
 * Projects strictly authorized operational metadata for a single student UID.
 * Never reads or returns passwords, tokens, private notes, saved opportunities,
 * personal applications, private exam scores, or private academic documents.
 */
async function buildOperationalStudentRecord(params: {
  uid: string;
  authUser?: UserRecord | null;
  userDocData?: Record<string, unknown> | null;
  db: ReturnType<typeof getFirebaseAdminFirestore>;
}): Promise<AuthorizedStudentDirectoryRecord> {
  const { uid, authUser, db } = params;

  let userDoc = params.userDocData ?? null;
  let deletionJob: AccountDeletionJobDocument | null = null;
  let activeAdminRole: string | null = null;
  let organizationMembershipCount: number | null = null;

  if (db) {
    const [userSnap, delSnap, adminSnap, memSnap] = await Promise.allSettled([
      userDoc === null ? db.collection('users').doc(uid).get() : Promise.resolve(null),
      db.collection(ACCOUNT_DELETION_JOBS_COLLECTION).doc(uid).get(),
      db.collection('admins').doc(uid).get(),
      db.collection('organizationMemberships').where('uid', '==', uid).limit(20).get(),
    ]);

    if (userDoc === null && userSnap.status === 'fulfilled' && userSnap.value && userSnap.value.exists) {
      userDoc = (userSnap.value.data() as Record<string, unknown>) || null;
    }
    if (delSnap.status === 'fulfilled' && delSnap.value.exists) {
      deletionJob = delSnap.value.data() as AccountDeletionJobDocument;
    }
    if (adminSnap.status === 'fulfilled' && adminSnap.value.exists) {
      const aData = adminSnap.value.data() as Record<string, unknown> | undefined;
      if (aData?.status === 'active' && typeof aData.role === 'string' && aData.role !== 'none') {
        activeAdminRole = aData.role;
      }
    }
    if (memSnap.status === 'fulfilled') {
      organizationMembershipCount = memSnap.value.docs.filter((d) => {
        const st = d.data()?.status;
        return st === 'active' || st === 'Active';
      }).length;
    }
  }

  const emailVerified = authUser
    ? Boolean(authUser.emailVerified)
    : Boolean(userDoc?.emailVerified);
  const rawEmail = authUser?.email || (typeof userDoc?.email === 'string' ? userDoc.email : null);
  const email = rawEmail ? rawEmail.trim().toLowerCase() : null;

  const displayName =
    (authUser?.displayName && authUser.displayName.trim()) ||
    (typeof userDoc?.displayName === 'string' && userDoc.displayName.trim()) ||
    (typeof userDoc?.name === 'string' && userDoc.name.trim()) ||
    'Unnamed account';

  const firestoreStatus =
    typeof userDoc?.accountStatus === 'string' ? userDoc.accountStatus : null;
  const disabled = Boolean(authUser?.disabled) || firestoreStatus === 'restricted';

  const lifecycleStatus = deriveLifecycleStatus({
    disabled,
    emailVerified,
    firestoreStatus,
    deletionJob,
  });

  const authProviders = authUser
    ? Array.from(
        new Set(
          (authUser.providerData || [])
            .map((p) => p.providerId)
            .filter((p): p is string => typeof p === 'string' && p.length > 0)
        )
      )
    : [];

  return {
    uid,
    displayName,
    email,
    emailVerified,
    registeredAt:
      toIso(authUser?.metadata?.creationTime) ||
      toIso(userDoc?.createdAt) ||
      null,
    lastSignInAt: toIso(authUser?.metadata?.lastSignInTime) || null,
    lifecycleStatus,
    disabled,
    authProviders,
    restrictionReason:
      typeof userDoc?.restrictionReason === 'string' && userDoc.restrictionReason.trim()
        ? userDoc.restrictionReason.trim()
        : null,
    restrictedAt: toIso(userDoc?.restrictedAt),
    restrictedByEmail:
      typeof userDoc?.restrictedByEmail === 'string' && userDoc.restrictedByEmail.trim()
        ? userDoc.restrictedByEmail.trim()
        : null,
    deletionRequest: deletionJob
      ? {
          status: deletionJob.status,
          blockingReason: deletionJob.blockingReason || null,
          requestedAt: toIso(deletionJob.createdAtMs),
          updatedAt: toIso(deletionJob.updatedAtMs),
        }
      : null,
    activeAdminRole,
    organizationMembershipCount,
    recordSource:
      authUser && db
        ? 'firebase_auth_and_firestore'
        : authUser
          ? 'firebase_auth_only'
          : 'firestore_only',
  };
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_users');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'view_users_and_roles');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const searchParams = req.nextUrl.searchParams;
  if(searchParams.get('directory')==='profiles'){
    const db=createServerSupabaseClient({useServiceRole:true});
    if(!db) return new Response(null,{status:503});
    const q=(searchParams.get('q')||'').trim().slice(0,160);
    const page=Number(searchParams.get('page')||0);
    if(!Number.isSafeInteger(page)||page<0||page>100000) return new Response(null,{status:400});
    let query=db.from('profiles').select(
      'firebase_uid,email,email_verified,display_name,primary_role,account_status,created_at,last_seen_at',
      {count:'exact'}
    );
    if(q) query=query.eq(q.includes('@')?'email':'firebase_uid',q.includes('@')?q.toLowerCase():q);
    const {data,count,error}=await query.order('created_at',{ascending:false}).order('firebase_uid').range(page*20,page*20+19);
    if(error) return new Response(null,{status:503});
    return Response.json({data,count},{headers:{'Cache-Control':'private, no-store'}});
  }
  const pageSize = clampPageSize(searchParams.get('pageSize'));
  const pageToken = (searchParams.get('pageToken') || '').trim() || undefined;
  const queryText = (searchParams.get('q') || '').trim().slice(0, 120);
  const statusFilter = (searchParams.get('status') || 'all').trim();

  const adminAuth = getFirebaseAdminAuth();
  const db = getFirebaseAdminFirestore();

  if (!adminAuth && !db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Firebase Auth and Firestore admin providers are not configured in this environment.',
      { status: 503, requestId }
    );
  }

  const canManageLifecycle =
    hasAdminPermission(permCheck.identity.adminRole, 'delete_opportunity') &&
    hasAdminPermission(permCheck.identity.adminRole, 'view_users_and_roles');

  try {
    // 1. Targeted O(1) lookup by exact email or UID when Firebase Auth is available
    if (adminAuth && queryText) {
      const looksLikeEmail = queryText.includes('@') && !queryText.includes(' ');
      const looksLikeUid = !looksLikeEmail && /^[A-Za-z0-9_-]{6,128}$/.test(queryText);

      if (looksLikeEmail) {
        try {
          const exactUser = await adminAuth.getUserByEmail(queryText.toLowerCase());
          const projected = await buildOperationalStudentRecord({
            uid: exactUser.uid,
            authUser: exactUser,
            db,
          });
          const filtered =
            statusFilter === 'all' || projected.lifecycleStatus === statusFilter
              ? [projected]
              : [];
          return jsonSuccess(
            {
              users: filtered,
              pagination: {
                pageSize,
                nextPageToken: null,
                hasMore: false,
                lookupMode: 'exact_email',
              },
              capabilities: {
                authProviderAvailable: true,
                firestoreAvailable: Boolean(db),
                canManageAccountLifecycle: canManageLifecycle,
                accountDeletionExecutionEnabled: false,
              },
            },
            { requestId, cacheStatus: 'BYPASS' }
          );
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code;
          if (code === 'auth/user-not-found') {
            return jsonSuccess(
              {
                users: [],
                pagination: {
                  pageSize,
                  nextPageToken: null,
                  hasMore: false,
                  lookupMode: 'exact_email',
                },
                capabilities: {
                  authProviderAvailable: true,
                  firestoreAvailable: Boolean(db),
                  canManageAccountLifecycle: canManageLifecycle,
                  accountDeletionExecutionEnabled: false,
                },
              },
              { requestId, cacheStatus: 'BYPASS' }
            );
          }
          // Fall through to bounded page scan on non-not-found errors
        }
      } else if (looksLikeUid) {
        try {
          const exactUser = await adminAuth.getUser(queryText);
          const projected = await buildOperationalStudentRecord({
            uid: exactUser.uid,
            authUser: exactUser,
            db,
          });
          const filtered =
            statusFilter === 'all' || projected.lifecycleStatus === statusFilter
              ? [projected]
              : [];
          return jsonSuccess(
            {
              users: filtered,
              pagination: {
                pageSize,
                nextPageToken: null,
                hasMore: false,
                lookupMode: 'exact_uid',
              },
              capabilities: {
                authProviderAvailable: true,
                firestoreAvailable: Boolean(db),
                canManageAccountLifecycle: canManageLifecycle,
                accountDeletionExecutionEnabled: false,
              },
            },
            { requestId, cacheStatus: 'BYPASS' }
          );
        } catch {
          // Not an exact UID; continue with bounded single-page listing
        }
      }
    }

    // 2. Bounded single-page Firebase Auth listing (never downloads full directory)
    if (adminAuth) {
      const listResult = await adminAuth.listUsers(pageSize, pageToken);
      const projectedAll = await Promise.all(
        listResult.users.map((u) =>
          buildOperationalStudentRecord({ uid: u.uid, authUser: u, db })
        )
      );

      const lowerQ = queryText.toLowerCase();
      const filtered = projectedAll.filter((item) => {
        if (statusFilter !== 'all' && item.lifecycleStatus !== statusFilter) {
          return false;
        }
        if (!lowerQ) return true;
        return (
          item.uid.toLowerCase().includes(lowerQ) ||
          item.displayName.toLowerCase().includes(lowerQ) ||
          (item.email || '').toLowerCase().includes(lowerQ)
        );
      });

      return jsonSuccess(
        {
          users: filtered,
          pagination: {
            pageSize,
            nextPageToken: listResult.pageToken || null,
            hasMore: Boolean(listResult.pageToken),
            lookupMode: 'bounded_auth_page',
          },
          capabilities: {
            authProviderAvailable: true,
            firestoreAvailable: Boolean(db),
            canManageAccountLifecycle: canManageLifecycle,
            accountDeletionExecutionEnabled: false,
          },
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    }

    // 3. Fallback bounded Firestore cursor listing when Firebase Auth admin is unavailable
    if (db) {
      let queryRef = db
        .collection('users')
        .orderBy(FieldPath.documentId())
        .limit(pageSize + 1);
      if (pageToken && isTenantId(pageToken)) {
        queryRef = queryRef.startAfter(pageToken);
      }

      const snap = await queryRef.get();
      const hasMore = snap.docs.length > pageSize;
      const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
      const nextPageToken = hasMore ? pageDocs[pageDocs.length - 1]?.id || null : null;

      const projectedAll = await Promise.all(
        pageDocs.map((docSnap) =>
          buildOperationalStudentRecord({
            uid: docSnap.id,
            authUser: null,
            userDocData: (docSnap.data() as Record<string, unknown>) || {},
            db,
          })
        )
      );

      const lowerQ = queryText.toLowerCase();
      const filtered = projectedAll.filter((item) => {
        if (statusFilter !== 'all' && item.lifecycleStatus !== statusFilter) {
          return false;
        }
        if (!lowerQ) return true;
        return (
          item.uid.toLowerCase().includes(lowerQ) ||
          item.displayName.toLowerCase().includes(lowerQ) ||
          (item.email || '').toLowerCase().includes(lowerQ)
        );
      });

      return jsonSuccess(
        {
          users: filtered,
          pagination: {
            pageSize,
            nextPageToken,
            hasMore,
            lookupMode: 'bounded_firestore_page',
          },
          capabilities: {
            authProviderAvailable: false,
            firestoreAvailable: true,
            canManageAccountLifecycle: false,
            accountDeletionExecutionEnabled: false,
          },
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    }

    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'No authoritative user directory storage is available.',
      { status: 503, requestId }
    );
  } catch (err) {
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      err instanceof Error
        ? `User directory query failed: ${err.message}`
        : 'User directory query failed.',
      { status: 502, requestId }
    );
  }
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_user_mut');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  // Enforce viewing + administrative lifecycle permission individually
  const viewCheck = requireServerAdminPermission(authResult, 'view_users_and_roles');
  if (!viewCheck.allowed) {
    return jsonError(viewCheck.errorCode, viewCheck.message, { requestId });
  }
  const lifecyclePerm = requireServerAdminPermission(authResult, 'delete_opportunity');
  if (!lifecyclePerm.allowed) {
    return jsonError(
      'FORBIDDEN',
      'Only authorized Super Admins and Admins can execute account lifecycle actions.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<{
    action?: string;
    targetUid?: string;
    reason?: string;
    confirmed?: boolean;
    deletionResolution?: 'reevaluate_blockers' | 'mark_blocked' | 'dismiss_request';
  }>(req, 16 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const action = String(parsed.data.action || '').trim();
  const targetUid = String(parsed.data.targetUid || '').trim();
  const reason = String(parsed.data.reason || '').trim();
  const confirmed = parsed.data.confirmed === true;

  if (!['restrict_account', 'restore_account', 'review_deletion_request'].includes(action)) {
    return jsonError(
      'VALIDATION_ERROR',
      'Supported actions are restrict_account, restore_account, and review_deletion_request.',
      { requestId }
    );
  }

  if (!isTenantId(targetUid)) {
    return jsonError('VALIDATION_ERROR', 'A valid target account UID is required.', {
      requestId,
    });
  }

  if (!confirmed) {
    return jsonError(
      'VALIDATION_ERROR',
      'Explicit confirmation is required before modifying account lifecycle state.',
      { requestId }
    );
  }

  if (reason.length < 8 || reason.length > 500) {
    return jsonError(
      'VALIDATION_ERROR',
      'Provide a recorded operational reason between 8 and 500 characters.',
      { requestId }
    );
  }

  const actor = viewCheck.identity;
  if (actor.uid === targetUid) {
    return jsonError(
      'FORBIDDEN',
      'Administrators cannot restrict, restore, or process deletion requests on their own account.',
      { requestId }
    );
  }

  const db = getFirebaseAdminFirestore();
  const adminAuth = getFirebaseAdminAuth();
  if (!db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative account storage is unavailable.',
      { status: 503, requestId }
    );
  }

  const nowIso = new Date().toISOString();
  const auditEventId = `adm_usr_${randomUUID()}`;

  try {
    // Protect active administrative accounts from unauthorized restriction
    const adminSnap = await db.collection('admins').doc(targetUid).get();
    const targetAdminData = adminSnap.exists
      ? (adminSnap.data() as { role?: string; status?: string })
      : null;
    const isTargetActiveAdmin =
      targetAdminData?.status === 'active' &&
      typeof targetAdminData.role === 'string' &&
      targetAdminData.role !== 'none';

    if (action === 'restrict_account') {
      if (!adminAuth) {
        return jsonError(
          'EXTERNAL_PROVIDER_UNCONFIGURED',
          'Firebase Auth Admin provider is required to enforce account restriction. No partial state was written.',
          { status: 503, requestId }
        );
      }

      if (isTargetActiveAdmin) {
        const superCheck = await checkAdminSuperAdminProtection(db, targetUid);
        if (superCheck.isSuperAdmin) {
          return jsonError(
            'CONFLICT',
            'Active Super Admin accounts cannot be restricted here. Revoke administrative privileges first through the role registry.',
            { status: 409, requestId }
          );
        }
        if (actor.adminRole !== 'super_admin') {
          return jsonError(
            'FORBIDDEN',
            'Only a Super Admin can restrict an account with an active administrative role.',
            { requestId }
          );
        }
      }

      const authUser = await adminAuth.getUser(targetUid);
      await adminAuth.updateUser(targetUid, { disabled: true });
      await adminAuth.revokeRefreshTokens(targetUid);

      const batch = db.batch();
      batch.set(
        db.collection('users').doc(targetUid),
        {
          accountStatus: 'restricted',
          restrictedAt: nowIso,
          restrictedByUid: actor.uid,
          restrictedByEmail: actor.email || actor.uid,
          restrictionReason: reason,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      batch.create(db.collection('adminAuditLogs').doc(auditEventId), {
        id: auditEventId,
        timestamp: nowIso,
        actorUid: actor.uid,
        actorEmail: actor.email || actor.uid,
        actorRole: actor.adminRole,
        action: 'student_account_restricted',
        targetEntityType: 'user',
        targetEntityId: targetUid,
        targetLabel: authUser.email || targetUid,
        previousState: authUser.disabled ? 'restricted' : 'active',
        newState: 'restricted',
        reason,
      });
      await batch.commit();

      const updatedUser = await adminAuth.getUser(targetUid);
      const projected = await buildOperationalStudentRecord({
        uid: targetUid,
        authUser: updatedUser,
        db,
      });

      return jsonSuccess(
        {
          user: projected,
          auditEventId,
          tokensRevoked: true,
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    }

    if (action === 'restore_account') {
      if (!adminAuth) {
        return jsonError(
          'EXTERNAL_PROVIDER_UNCONFIGURED',
          'Firebase Auth Admin provider is required to restore restricted accounts.',
          { status: 503, requestId }
        );
      }

      const authUser = await adminAuth.getUser(targetUid);
      await adminAuth.updateUser(targetUid, { disabled: false });

      const batch = db.batch();
      batch.set(
        db.collection('users').doc(targetUid),
        {
          accountStatus: 'active',
          restrictionReason: null,
          restrictedAt: null,
          restrictedByUid: null,
          restrictedByEmail: null,
          restoredAt: nowIso,
          restoredByUid: actor.uid,
          restoredByEmail: actor.email || actor.uid,
          restorationReason: reason,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      batch.create(db.collection('adminAuditLogs').doc(auditEventId), {
        id: auditEventId,
        timestamp: nowIso,
        actorUid: actor.uid,
        actorEmail: actor.email || actor.uid,
        actorRole: actor.adminRole,
        action: 'student_account_restored',
        targetEntityType: 'user',
        targetEntityId: targetUid,
        targetLabel: authUser.email || targetUid,
        previousState: 'restricted',
        newState: 'active',
        reason,
      });
      await batch.commit();

      const updatedUser = await adminAuth.getUser(targetUid);
      const projected = await buildOperationalStudentRecord({
        uid: targetUid,
        authUser: updatedUser,
        db,
      });

      return jsonSuccess(
        {
          user: projected,
          auditEventId,
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    }

    // Action: review_deletion_request (safe governance review; never bypasses deletion release gate)
    const resolution = parsed.data.deletionResolution || 'reevaluate_blockers';
    const jobRef = db.collection(ACCOUNT_DELETION_JOBS_COLLECTION).doc(targetUid);
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) {
      return jsonError(
        'NOT_FOUND',
        `No recorded deletion request exists for account "${targetUid}".`,
        { requestId }
      );
    }
    const existingJob = jobSnap.data() as AccountDeletionJobDocument;
    if (existingJob.status === 'completed') {
      return jsonError(
        'CONFLICT',
        'Completed account deletion records cannot be modified.',
        { status: 409, requestId }
      );
    }

    const blockerCheck = await inspectAccountDeletionBlockingReasons({
      db,
      uid: targetUid,
      email: existingJob.email,
    });

    const nextStatus: AccountDeletionJobDocument['status'] =
      resolution === 'mark_blocked' || !blockerCheck.canProceed
        ? 'blocked'
        : resolution === 'dismiss_request'
          ? 'failed'
          : 'pending';

    const nextBlockingReason = !blockerCheck.canProceed
      ? blockerCheck.blockingReason || 'Blocked by governance ownership safeguard.'
      : resolution === 'mark_blocked'
        ? reason
        : resolution === 'dismiss_request'
          ? `Dismissed by admin review: ${reason}`
          : null;

    const batch = db.batch();
    batch.set(
      jobRef,
      {
        status: nextStatus,
        blockingReason: nextBlockingReason,
        updatedAtMs: Date.now(),
        lastReviewedByUid: actor.uid,
        lastReviewedByEmail: actor.email || actor.uid,
        lastReviewedAtIso: nowIso,
        lastReviewReason: reason,
      },
      { merge: true }
    );
    batch.create(db.collection('adminAuditLogs').doc(auditEventId), {
      id: auditEventId,
      timestamp: nowIso,
      actorUid: actor.uid,
      actorEmail: actor.email || actor.uid,
      actorRole: actor.adminRole,
      action: 'student_deletion_request_reviewed',
      targetEntityType: 'user',
      targetEntityId: targetUid,
      targetLabel: existingJob.email || targetUid,
      previousState: existingJob.status,
      newState: nextStatus,
      reason,
    });
    await batch.commit();

    const authUser = adminAuth ? await adminAuth.getUser(targetUid).catch(() => null) : null;
    const projected = await buildOperationalStudentRecord({
      uid: targetUid,
      authUser,
      db,
    });

    return jsonSuccess(
      {
        user: projected,
        blockerEvaluation: blockerCheck,
        auditEventId,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (err) {
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      err instanceof Error
        ? `Account lifecycle operation failed: ${err.message}`
        : 'Account lifecycle operation failed.',
      { status: 502, requestId }
    );
  }
}
