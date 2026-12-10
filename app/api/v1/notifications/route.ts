import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { generateRequestId, jsonError, jsonSuccess, parseBoundedJsonBody } from '@/lib/backend/core/api-utils';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';

export async function GET(req: NextRequest) {
  const requestId = generateRequestId('ntf_ls');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  }
  if (!auth.identity.emailVerified) return jsonError('FORBIDDEN', 'Verified identity required.', { requestId });
  const db = getFirebaseAdminFirestore();
  if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Notification storage unavailable.', { requestId });
  try {
    const snapshot = await db.collection('notificationOutbox').where('recipientUid', '==', auth.identity.uid).limit(101).get();
    if (snapshot.size > 100) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Notification history requires pagination.', { requestId });
    const records = snapshot.docs.map(doc => {
      const data = doc.data();
      return {
        outboxId: doc.id,
        templateType: typeof data.templateType === 'string' ? data.templateType : null,
        status: typeof data.status === 'string' ? data.status : null,
        subject: typeof data.subject === 'string' ? data.subject : '',
        textBody: typeof data.textBody === 'string' ? data.textBody : '',
        createdAtIso: typeof data.createdAtIso === 'string' ? data.createdAtIso : null,
        updatedAtIso: typeof data.updatedAtIso === 'string' ? data.updatedAtIso : null,
        read: Boolean(data.read),
        dismissed: Boolean(data.dismissed),
      };
    }).filter(r => !r.dismissed);

    const unreadCount = records.filter(r => !r.read).length;
    const { email, webPush } = loadBackendEnvConfig().config;
    return jsonSuccess({
      outboxRecords: records,
      totalCount: records.length,
      unreadCount,
      channelStatus: { inApp: 'active', transactionalEmail: email.status, webPush: webPush.status },
    }, { requestId, cacheStatus: 'BYPASS' });
  } catch {
    return jsonError('UPSTREAM_UNAVAILABLE', 'Notification history unavailable.', { requestId });
  }
}

/** Owner-scoped PATCH: mark notification as read/dismissed or mark all read. */
export async function PATCH(req: NextRequest) {
  const requestId = generateRequestId('ntf_upd');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  }
  if (!auth.identity.emailVerified) return jsonError('FORBIDDEN', 'Verified identity required.', { requestId });
  const db = getFirebaseAdminFirestore();
  if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Notification storage unavailable.', { requestId });

  const bodyResult = await parseBoundedJsonBody(req, 8192);
  if (!bodyResult.ok) {
    return jsonError(bodyResult.code, bodyResult.message, { requestId });
  }

  const payload = (bodyResult.data || {}) as {
    outboxId?: string;
    action?: 'mark_read' | 'mark_all_read' | 'dismiss';
  };

  try {
    const outboxRef = db.collection('notificationOutbox');
    if (payload.action === 'mark_all_read') {
      const snapshot = await outboxRef.where('recipientUid', '==', auth.identity.uid).get();
      const batch = db.batch();
      for (const doc of snapshot.docs) {
        batch.set(doc.ref, { read: true, updatedAtIso: new Date().toISOString() }, { merge: true });
      }
      await batch.commit();
      return jsonSuccess({ updated: true, action: 'mark_all_read' }, { requestId });
    }

    if (payload.outboxId && (payload.action === 'mark_read' || payload.action === 'dismiss')) {
      const docRef = outboxRef.doc(payload.outboxId);
      const snap = await docRef.get();
      if (!snap.exists || snap.data()?.recipientUid !== auth.identity.uid) {
        return jsonError('NOT_FOUND', 'Notification not found.', { requestId });
      }
      const updateData: Record<string, any> = { updatedAtIso: new Date().toISOString() };
      if (payload.action === 'mark_read') updateData.read = true;
      if (payload.action === 'dismiss') updateData.dismissed = true;

      await docRef.set(updateData, { merge: true });
      return jsonSuccess({ updated: true, outboxId: payload.outboxId, action: payload.action }, { requestId });
    }

    return jsonError('VALIDATION_ERROR', 'Invalid notification update action.', { requestId });
  } catch {
    return jsonError('UPSTREAM_UNAVAILABLE', 'Notification update unavailable.', { requestId });
  }
}

/** Transactional messages must originate from trusted domain events, never arbitrary browser payloads. */
export async function POST(req: NextRequest) {
  const requestId = generateRequestId('ntf_enq');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  }
  return jsonError('FORBIDDEN', 'Transactional notification creation is restricted to trusted server events.', { requestId });
}
