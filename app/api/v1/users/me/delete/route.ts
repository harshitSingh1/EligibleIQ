import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import { generateRequestId, jsonError, parseBoundedJsonBody } from '@/lib/backend/core/api-utils';
import { ACCOUNT_DELETION_CONFIRMATION_PHRASE } from '@/lib/settings/settings-engine';

export async function POST(req: NextRequest) {
  const requestId = generateRequestId('del');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  }
  if (!auth.identity.emailVerified) return jsonError('FORBIDDEN', 'Verified identity required.', { requestId });
  const parsed = await parseBoundedJsonBody<{ confirmationText?: unknown; targetUid?: unknown }>(req, 16384);
  if (!parsed.ok) return jsonError(parsed.code, parsed.message, { requestId });
  if (typeof parsed.data.confirmationText !== 'string' || parsed.data.confirmationText.trim() !== ACCOUNT_DELETION_CONFIRMATION_PHRASE) {
    return jsonError('VALIDATION_ERROR', `Please type "${ACCOUNT_DELETION_CONFIRMATION_PHRASE}" exactly to confirm account deletion.`, { requestId });
  }
  if (parsed.data.targetUid !== undefined && parsed.data.targetUid !== auth.identity.uid) {
    return jsonError('FORBIDDEN', 'Cross-account deletion is strictly prohibited.', { requestId });
  }
  // Release blocker: current service swallows ownership/cleanup failures and
  // can remove the provider identity after incomplete cleanup. Fail closed.
  return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED',
    'Account deletion is temporarily unavailable pending secure lifecycle verification. No account data was deleted.',
    { requestId });
}
