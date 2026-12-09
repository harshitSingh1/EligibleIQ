import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { authorizeDurableOrganizationAccess } from '@/lib/backend/auth/organization-access';
import { generateRequestId, jsonError } from '@/lib/backend/core/api-utils';

async function handle(req: NextRequest, context: { params: Promise<{ id: string }> }, action: 'view' | 'create' | 'delete') {
  const requestId = req.headers.get('x-request-id') || generateRequestId('vdoc');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const access = await authorizeDurableOrganizationAccess({ authResult, targetOrganizationId: organizationId, resource: 'verification_documents', action, allowMaukaLoopAdminRead: action === 'view' });
  if (!access.allowed) return jsonError(access.errorCode, access.message, { requestId });
  // Previous metadata store was process-local and deletion did not bind document ownership
  // to the URL tenant. Re-enable only with durable metadata and transactional ownership checks.
  return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Private verification document persistence is not yet available.', { requestId });
}
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) { return handle(req, context, 'view'); }
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) { return handle(req, context, 'create'); }
export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) { return handle(req, context, 'delete'); }
