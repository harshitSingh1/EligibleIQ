import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { generateRequestId, jsonError, jsonSuccess } from '@/lib/backend/core/api-utils';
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
    const records = snapshot.docs.filter(doc => doc.data().recipientUid === auth.identity?.uid).map(doc => {
      const data = doc.data();
      return {
        outboxId: doc.id,
        templateType: typeof data.templateType === 'string' ? data.templateType : null,
        status: typeof data.status === 'string' ? data.status : null,
        createdAtIso: typeof data.createdAtIso === 'string' ? data.createdAtIso : null,
        updatedAtIso: typeof data.updatedAtIso === 'string' ? data.updatedAtIso : null,
      };
    });
    const { email, webPush } = loadBackendEnvConfig().config;
    return jsonSuccess({
      outboxRecords: records,
      totalCount: records.length,
      channelStatus: { inApp: 'active', transactionalEmail: email.status, webPush: webPush.status },
    }, { requestId, cacheStatus: 'BYPASS' });
  } catch {
    return jsonError('UPSTREAM_UNAVAILABLE', 'Notification history unavailable.', { requestId });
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
