import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  enqueueTransactionalNotification,
  generateRequestId,
  jsonError,
  jsonSuccess,
  listNotificationOutboxRecords,
  loadBackendEnvConfig,
  parseBoundedJsonBody,
  TRANSACTIONAL_TEMPLATE_TYPES,
  TransactionalTemplateType,
} from '@/lib/backend';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('ntf_ls');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required.',
      { requestId }
    );
  }

  const { identity } = authResult;
  const isAdmin = identity.adminRole !== 'none';
  const records = isAdmin
    ? listNotificationOutboxRecords()
    : listNotificationOutboxRecords({ recipientUid: identity.uid });

  const envReport = loadBackendEnvConfig();

  return jsonSuccess(
    {
      outboxRecords: records,
      totalCount: records.length,
      channelStatus: {
        inApp: 'active',
        transactionalEmail: envReport.config.email.status,
        webPush: envReport.config.webPush.status,
      },
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('ntf_enq');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<{
    idempotencyKey?: string;
    templateType?: string;
    recipientEmail?: string;
    variables?: Record<string, string | number>;
  }>(req, 32 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const templateType = String(
    parsed.data.templateType || ''
  ) as TransactionalTemplateType;
  if (!TRANSACTIONAL_TEMPLATE_TYPES.includes(templateType)) {
    return jsonError(
      'VALIDATION_ERROR',
      `Invalid templateType "${templateType}".`,
      { requestId }
    );
  }

  const recipientEmail = String(
    parsed.data.recipientEmail || authResult.identity.email || ''
  ).trim();
  if (!recipientEmail || !recipientEmail.includes('@')) {
    return jsonError('VALIDATION_ERROR', 'Valid recipientEmail is required.', {
      requestId,
    });
  }

  const idempotencyKey =
    String(parsed.data.idempotencyKey || '').trim() ||
    `ntf_${authResult.identity.uid}_${templateType}_${Date.now()}`;

  const result = enqueueTransactionalNotification({
    idempotencyKey,
    templateType,
    recipientUid: authResult.identity.uid,
    recipientEmail,
    variables: parsed.data.variables || {},
  });

  const envReport = loadBackendEnvConfig();

  return jsonSuccess(
    {
      enqueued: result.enqueued,
      deduplicated: result.deduplicated,
      outboxRecord: result.record,
      channelStatus: {
        inApp: 'active',
        transactionalEmail: envReport.config.email.status,
        webPush: envReport.config.webPush.status,
      },
    },
    {
      status: result.deduplicated ? 200 : 202,
      requestId,
      idempotencyReplayed: result.deduplicated,
      cacheStatus: 'BYPASS',
    }
  );
}
