import { generateRequestId, jsonError } from '@/lib/backend/core/api-utils';

/**
 * Legacy arbitrary outbound URL probing is disabled until a server-owned source
 * allowlist, DNS/address validation with pinned connections, redirect checks,
 * and authenticated authorization are available.
 */
export async function POST() {
  const requestId = generateRequestId('srcchk');
  return jsonError(
    'EXTERNAL_PROVIDER_UNCONFIGURED',
    'Live URL probing is temporarily disabled pending secure source verification.',
    { requestId }
  );
}
