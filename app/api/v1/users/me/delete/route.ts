import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import { generateRequestId, jsonError } from '@/lib/backend/core/api-utils';

// Fail closed until durable ownership checks, recent authentication and
// resumable cross-provider deletion are integrated. Never purge partial data.
export async function POST(req: NextRequest) {
  const requestId = generateRequestId('del');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  }
  if (!auth.identity.emailVerified) {
    return jsonError('FORBIDDEN', 'Verified identity required.', { requestId });
  }
  return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED',
    'Account deletion is temporarily unavailable while secure account lifecycle processing is being integrated. No account data was deleted.',
    { requestId });
}
