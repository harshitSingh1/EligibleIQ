import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import {
  checkRateLimit,
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
} from '@/lib/backend/core/api-utils';
import {
  addRequesterSupportReplyServer,
  SupportTicketStoreError,
} from '@/lib/support/support-tickets';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('sup_rep');
  const forwarded = req.headers.get('x-forwarded-for');
  const clientKey = forwarded ? forwarded.split(',')[0]?.trim() || 'anon' : 'anon';

  const rate = checkRateLimit(`support_reply:${clientKey}`, 24, 60_000);
  if (!rate.allowed) {
    return jsonError('RATE_LIMITED', 'Too many replies sent. Please wait a minute.', {
      requestId,
      details: { resetAfterMs: rate.resetAfterMs },
    });
  }

  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(
      auth.errorCode || 'UNAUTHENTICATED',
      auth.errorMessage || 'Authentication is required to reply to a ticket.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<{ message?: unknown }>(req, 16 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  try {
    const resolved = await context.params;
    const ticket = await addRequesterSupportReplyServer({
      identity: auth.identity,
      ticketId: resolved.id,
      messageInput: parsed.data.message,
    });
    return jsonSuccess(
      { ticket },
      {
        requestId,
        cacheStatus: 'BYPASS',
        headers: { 'Cache-Control': 'private, no-store' },
      }
    );
  } catch (err) {
    if (err instanceof SupportTicketStoreError) {
      return jsonError(err.code, err.message, {
        status: err.statusCode,
        requestId,
        details: err.details,
      });
    }
    return jsonError(
      'INTERNAL_SERVER_ERROR',
      'Unable to record your reply right now.',
      { requestId }
    );
  }
}
