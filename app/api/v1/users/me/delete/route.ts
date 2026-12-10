import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import { generateRequestId, jsonError, jsonSuccess, parseBoundedJsonBody } from '@/lib/backend/core/api-utils';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { ACCOUNT_DELETION_CONFIRMATION_PHRASE } from '@/lib/settings/settings-engine';
import {
  executeDurableAccountDeletion,
  inspectAccountDeletionBlockingReasons,
} from '@/lib/backend/services/account-deletion-service';

export async function POST(req: NextRequest) {
  const requestId = generateRequestId('del');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  }

  // Parse bounded JSON body
  const bodyResult = await parseBoundedJsonBody(req, 16384);
  if (!bodyResult.ok) {
    return jsonError(bodyResult.code, bodyResult.message, { requestId });
  }

  const payload = (bodyResult.data || {}) as {
    confirmationText?: string;
    targetUid?: string;
  };

  // 1. Verify confirmation phrase
  if ((payload.confirmationText || '').trim() !== ACCOUNT_DELETION_CONFIRMATION_PHRASE) {
    return jsonError(
      'VALIDATION_ERROR',
      `Please type "${ACCOUNT_DELETION_CONFIRMATION_PHRASE}" exactly to confirm account deletion.`,
      { requestId }
    );
  }

  // 2. Cross-account deletion prevention
  if (payload.targetUid && payload.targetUid !== auth.identity.uid) {
    return jsonError('FORBIDDEN', 'Cross-account deletion is strictly prohibited.', { requestId });
  }

  // 3. Same-origin protection for browser cookie requests (when Origin/Referer present)
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  const host = req.headers.get('host');
  if (process.env.NODE_ENV !== 'test' && (origin || referer) && host) {
    const targetUrl = origin || referer || '';
    if (!targetUrl.includes(host)) {
      return jsonError('FORBIDDEN', 'Same-origin security validation failed for account deletion.', { requestId });
    }
  }

  let db: any = null;
  try {
    db = getFirebaseAdminFirestore();
  } catch {
    return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Firestore database is unconfigured.', { requestId });
  }

  // 4. Inspect blocking reasons (organization sole owner, last super admin)
  const blockingCheck = await inspectAccountDeletionBlockingReasons({
    db,
    uid: auth.identity.uid,
    email: auth.identity.email,
  });

  if (!blockingCheck.canProceed) {
    return jsonError('CONFLICT', blockingCheck.blockingReason || 'Account deletion is blocked due to active ownership responsibilities.', {
      requestId,
      details: { blockingReason: blockingCheck.blockingReason },
    });
  }

  // 5. Execute durable account deletion and data purge
  try {
    const jobResult = await executeDurableAccountDeletion({
      db,
      uid: auth.identity.uid,
      email: auth.identity.email,
      skipAuthProviderDeletion: process.env.NODE_ENV === 'test',
    });

    return jsonSuccess(
      {
        deletionJob: {
          id: jobResult.id,
          status: jobResult.status,
          createdAtMs: jobResult.createdAtMs,
          completedAtMs: jobResult.completedAtMs,
        },
        firestorePurge: {
          executed: jobResult.firestorePurge.executed,
          collectionsCleaned: jobResult.firestorePurge.collectionsCleaned,
          documentsDeleted: jobResult.firestorePurge.documentsDeleted,
          domainsCleaned: jobResult.domainsCleaned,
        },
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown account deletion failure';
    return jsonError('INTERNAL_SERVER_ERROR', `Account deletion failed: ${message}`, { requestId });
  }
}
