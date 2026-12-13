import { NextRequest } from 'next/server';
import { AUTH_COOKIE_NAMES } from '@/lib/auth/supabase-auth-server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import {
  checkRateLimit,
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
} from '@/lib/backend/core/api-utils';
import {
  createSupportTicketServer,
  listRequesterSupportTicketsServer,
  SupportTicketStoreError,
} from '@/lib/support/support-tickets';

export const dynamic = 'force-dynamic';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || 'anon_support';
  }
  return 'anon_support';
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('sup_get');
  const rate = checkRateLimit(`support_list:${getClientKey(req)}`, 60, 60_000);
  if (!rate.allowed) {
    return jsonError('RATE_LIMITED', 'Too many requests. Please wait a moment.', {
      requestId,
      details: { resetAfterMs: rate.resetAfterMs },
    });
  }

  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(
      auth.errorCode || 'UNAUTHENTICATED',
      auth.errorMessage || 'Sign in with a verified account to view your support tickets.',
      { requestId }
    );
  }

  try {
    const tickets = await listRequesterSupportTicketsServer({
      identity: auth.identity,
    });
    return jsonSuccess(
      { tickets },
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
      'Unable to load your support tickets.',
      { requestId }
    );
  }
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('sup_post');
  const rate = checkRateLimit(`support_create:${getClientKey(req)}`, 10, 60_000);
  if (!rate.allowed) {
    return jsonError(
      'RATE_LIMITED',
      'Too many support submissions in a short window. Please wait a minute before trying again.',
      {
        requestId,
        details: { resetAfterMs: rate.resetAfterMs },
      }
    );
  }

  const hasBearer = Boolean(req.headers.get('authorization')?.trim());
  const hasSupabaseSessionHint = Boolean(
    req.cookies.get(AUTH_COOKIE_NAMES.accessToken)?.value &&
      req.headers.get('x-expected-account-uid')?.trim()
  );

  let authenticatedIdentity = null;
  if (hasBearer || hasSupabaseSessionHint) {
    const auth = await verifyStudentRequest(req);
    if (!auth.authenticated || !auth.identity) {
      return jsonError(
        auth.errorCode || 'UNAUTHENTICATED',
        auth.errorMessage || 'Your session could not be verified. Sign in again or sign out to submit as a guest.',
        { requestId }
      );
    }
    authenticatedIdentity = auth.identity;
  }

  const parsed = await parseBoundedJsonBody<{
    category?: unknown;
    subject?: unknown;
    message?: unknown;
    opportunityId?: unknown;
    contactEmail?: unknown;
    websiteTrap?: unknown;
  }>(req, 32 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  try {
    const result = await createSupportTicketServer({
      authenticatedIdentity,
      input: parsed.data,
    });
    return jsonSuccess(result, {
      status: 201,
      requestId,
      cacheStatus: 'BYPASS',
      headers: { 'Cache-Control': 'private, no-store' },
    });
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
      'Support ticket submission failed unexpectedly.',
      { requestId }
    );
  }
}
