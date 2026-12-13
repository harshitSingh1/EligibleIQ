import { NextRequest } from 'next/server';
import {
  hasAdminPermission,
  type AdminActorIdentity,
} from '@/lib/admin/admin-engine';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import {
  listAdminSupportTicketsServer,
  SupportTicketStoreError,
  updateAdminSupportTicketServer,
} from '@/lib/support/support-tickets';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_sup_get');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const permCheck = requireServerAdminPermission(authResult, 'view_support_tickets');

  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const sp = req.nextUrl.searchParams;
  const status = sp.get('status') || 'all';
  const category = sp.get('category') || 'all';
  const query = sp.get('q') || '';

  try {
    const tickets = await listAdminSupportTicketsServer({
      status,
      category,
      query,
      limit: 200,
    });
    return jsonSuccess(
      {
        tickets,
        canManage: hasAdminPermission(
          permCheck.identity.adminRole,
          'manage_support_tickets'
        ),
        actorRole: permCheck.identity.adminRole,
      },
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
      'Unable to load administrative support inbox.',
      { requestId }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_sup_upd');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const permCheck = requireServerAdminPermission(authResult, 'manage_support_tickets');

  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const parsed = await parseBoundedJsonBody<{
    ticketId?: unknown;
    status?: unknown;
    category?: unknown;
    publicReply?: unknown;
    internalNote?: unknown;
    resolutionSummary?: unknown;
    claimTicket?: unknown;
  }>(req, 32 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const actorIdentity: AdminActorIdentity = {
    uid: permCheck.identity.uid,
    email: permCheck.identity.email || '',
    displayName:
      permCheck.identity.displayName ||
      permCheck.identity.email ||
      permCheck.identity.uid,
    emailVerified: permCheck.identity.emailVerified === true,
    role: permCheck.identity.adminRole,
  };

  try {
    const result = await updateAdminSupportTicketServer({
      actor: actorIdentity,
      ticketId: String(parsed.data.ticketId || ''),
      status: parsed.data.status,
      category: parsed.data.category,
      publicReply: parsed.data.publicReply,
      internalNote: parsed.data.internalNote,
      resolutionSummary: parsed.data.resolutionSummary,
      claimTicket: parsed.data.claimTicket === true,
    });
    return jsonSuccess(result, {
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
      'Unable to update support ticket.',
      { requestId }
    );
  }
}
