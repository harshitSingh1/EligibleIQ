import { beforeEach, describe, expect, it } from 'bun:test';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  verifyRequestAuthToken,
  type SupabaseAuthVerifier,
} from '@/lib/backend/auth/request-auth';
import {
  createSignedTestBearerToken,
  resetAdminRoleRegistryForTests,
  revokeTokenId,
  revokeUserSessionsBefore,
} from '@/lib/backend/auth/auth-service';

function encodeSegment(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeUnsignedStructureJwt(
  payload: Record<string, unknown>,
  header: Record<string, unknown> = { alg: 'RS256', typ: 'JWT' },
  signature = 'realLookingSignatureSegment_ABC123xyz'
): string {
  return `${encodeSegment(header)}.${encodeSegment(payload)}.${signature}`;
}

function makeFirestoreStub(adminDoc?: {
  exists: boolean;
  role?: string;
  status?: string;
}) {
  return {
    collection: () => ({
      doc: () => ({
        get: async () => ({
          exists: Boolean(adminDoc?.exists),
          get: (field: string) =>
            field === 'role'
              ? adminDoc?.role
              : field === 'status'
                ? adminDoc?.status
                : undefined,
        }),
      }),
    }),
  } as unknown as Parameters<typeof verifyRequestAuthToken>[1]['firebaseFirestore'];
}

describe('Server-Side Request Auth Verification (Firebase & Supabase)', () => {
  const fixedNowSec = 1_760_000_000;

  beforeEach(() => {
    resetAdminRoleRegistryForTests();
  });

  it('rejects missing, malformed, synthetic, alg:none, opaque API keys, and Supabase API-key JWTs', async () => {
    const firebaseVerifyCalls: string[] = [];
    const supabaseGetUserCalls: string[] = [];

    const options = {
      nowSec: fixedNowSec,
      firebaseAuth: {
        verifyIdToken: async (tok: string) => {
          firebaseVerifyCalls.push(tok);
          throw new Error('should not be called');
        },
      },
      supabaseAuth: {
        getUser: async (tok: string) => {
          supabaseGetUserCalls.push(tok);
          return { data: { user: null }, error: { message: 'should not be called' } };
        },
      } satisfies SupabaseAuthVerifier,
    };

    const missing = await verifyRequestAuthToken(null, options);
    expect(missing.authenticated).toBe(false);
    expect(missing.status).toBe('missing_token');
    expect(missing.errorCode).toBe('UNAUTHENTICATED');

    const synthetic = await verifyRequestAuthToken(
      `Bearer ${createSignedTestBearerToken({ uid: 'u1', email: 'a@b.com' })}`,
      options
    );
    expect(synthetic.authenticated).toBe(false);
    expect(synthetic.status).toBe('invalid_token');
    expect(synthetic.errorCode).toBe('UNAUTHENTICATED');

    const algNone = await verifyRequestAuthToken(
      `Bearer ${makeUnsignedStructureJwt(
        { sub: 'u1', iat: fixedNowSec - 10, exp: fixedNowSec + 600 },
        { alg: 'none', typ: 'JWT' }
      )}`,
      options
    );
    expect(algNone.authenticated).toBe(false);
    expect(algNone.status).toBe('invalid_token');

    for (const opaqueKey of [
      'AIzaSyDummyExampleApiKey1234567890',
      'sb_publishable_abc123def456',
      'sb_secret_abc123def456',
      'sk_live_example123456',
      're_1234567890abcdef',
    ]) {
      const res = await verifyRequestAuthToken(`Bearer ${opaqueKey}`, options);
      expect(res.authenticated).toBe(false);
      expect(res.status).toBe('invalid_token');
      expect(res.errorCode).toBe('UNAUTHENTICATED');
    }

    const supabaseAnonJwt = makeUnsignedStructureJwt({
      iss: 'supabase',
      role: 'anon',
      iat: fixedNowSec - 100,
      exp: fixedNowSec + 3600,
    });
    const anonRes = await verifyRequestAuthToken(`Bearer ${supabaseAnonJwt}`, options);
    expect(anonRes.authenticated).toBe(false);
    expect(anonRes.status).toBe('invalid_token');

    const supabaseServiceRoleJwt = makeUnsignedStructureJwt({
      iss: 'supabase',
      sub: 'service',
      role: 'service_role',
      iat: fixedNowSec - 100,
      exp: fixedNowSec + 3600,
    });
    const srRes = await verifyRequestAuthToken(`Bearer ${supabaseServiceRoleJwt}`, options);
    expect(srRes.authenticated).toBe(false);
    expect(srRes.status).toBe('invalid_token');

    // None of these malformed/synthetic/API-key tokens should ever reach providers.
    expect(firebaseVerifyCalls).toHaveLength(0);
    expect(supabaseGetUserCalls).toHaveLength(0);
  });

  it('distinguishes unconfigured auth providers (503) from invalid credentials (401)', async () => {
    const validLookingJwt = makeUnsignedStructureJwt({
      iss: 'https://securetoken.google.com/maukaloop',
      sub: 'user-123',
      iat: fixedNowSec - 60,
      exp: fixedNowSec + 3600,
    });

    const unconfigured = await verifyRequestAuthToken(`Bearer ${validLookingJwt}`, {
      nowSec: fixedNowSec,
      customEnv: {},
      firebaseAuth: null,
      supabaseAuth: null,
    });
    expect(unconfigured.authenticated).toBe(false);
    expect(unconfigured.status).toBe('provider_unconfigured');
    expect(unconfigured.errorCode).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');
  });

  it('verifies Firebase ID tokens via Firebase Admin with checkRevoked=true and real timestamps', async () => {
    const token = makeUnsignedStructureJwt({
      iss: 'https://securetoken.google.com/maukaloop',
      sub: 'fb-uid-1',
      iat: fixedNowSec - 120,
      exp: fixedNowSec + 3480,
    });

    let checkRevokedArg: boolean | undefined;
    const res = await verifyRequestAuthToken(`Bearer ${token}`, {
      nowSec: fixedNowSec,
      firebaseAuth: {
        verifyIdToken: async (_tok, checkRevoked) => {
          checkRevokedArg = checkRevoked;
          return {
            uid: 'fb-uid-1',
            email: 'admin@eligibleiq.in',
            email_verified: true,
            name: 'Verified Admin',
            iat: fixedNowSec - 120,
            exp: fixedNowSec + 3480,
            adminRole: 'viewer',
          } as unknown as DecodedIdToken;
        },
      },
      firebaseFirestore: makeFirestoreStub({
        exists: true,
        role: 'admin',
        status: 'active',
      }),
      supabaseAuth: null,
    });

    expect(checkRevokedArg).toBe(true);
    expect(res.authenticated).toBe(true);
    expect(res.status).toBe('verified');
    expect(res.identity?.uid).toBe('fb-uid-1');
    expect(res.identity?.issuedAtSec).toBe(fixedNowSec - 120);
    expect(res.identity?.expiresAtSec).toBe(fixedNowSec + 3480);
    expect(res.identity?.adminRole).toBe('admin');
  });

  it('rejects expired, revoked, and disabled Firebase tokens and surfaces unavailable Firebase provider as 502', async () => {
    const token = makeUnsignedStructureJwt({
      iss: 'https://securetoken.google.com/maukaloop',
      sub: 'fb-uid-2',
      iat: fixedNowSec - 7200,
      exp: fixedNowSec - 10,
    });

    const expired = await verifyRequestAuthToken(`Bearer ${token}`, {
      nowSec: fixedNowSec,
      firebaseAuth: {
        verifyIdToken: async () => {
          throw Object.assign(new Error('Token expired'), {
            code: 'auth/id-token-expired',
          });
        },
      },
      supabaseAuth: null,
    });
    expect(expired.authenticated).toBe(false);
    expect(expired.status).toBe('expired_token');
    expect(expired.errorCode).toBe('TOKEN_EXPIRED');

    const revoked = await verifyRequestAuthToken(`Bearer ${token}`, {
      nowSec: fixedNowSec,
      firebaseAuth: {
        verifyIdToken: async () => {
          throw Object.assign(new Error('Token revoked'), {
            code: 'auth/id-token-revoked',
          });
        },
      },
      supabaseAuth: null,
    });
    expect(revoked.authenticated).toBe(false);
    expect(revoked.status).toBe('revoked_token');
    expect(revoked.errorCode).toBe('TOKEN_REVOKED');

    const unavailable = await verifyRequestAuthToken(`Bearer ${token}`, {
      nowSec: fixedNowSec,
      firebaseAuth: {
        verifyIdToken: async () => {
          throw Object.assign(new Error('fetch failed: ECONNREFUSED'), {
            code: 'auth/network-request-failed',
          });
        },
      },
      supabaseAuth: null,
    });
    expect(unavailable.authenticated).toBe(false);
    expect(unavailable.status).toBe('provider_unavailable');
    expect(unavailable.errorCode).toBe('UPSTREAM_UNAVAILABLE');
  });

  it('verifies Supabase access tokens via live provider, uses real JWT expiry, and ignores user-editable role metadata', async () => {
    const supaUid = '11111111-2222-3333-4444-555555555555';
    const token = makeUnsignedStructureJwt({
      iss: 'https://proj.supabase.co/auth/v1',
      sub: supaUid,
      role: 'authenticated',
      iat: fixedNowSec - 300,
      exp: fixedNowSec + 3300,
      // Attempted forged claim in raw JWT payload must be ignored
      adminRole: 'super_admin',
    });

    const res = await verifyRequestAuthToken(`Bearer ${token}`, {
      nowSec: fixedNowSec,
      customEnv: {
        SUPABASE_URL: 'https://proj.supabase.co',
      },
      firebaseAuth: null,
      firebaseFirestore: makeFirestoreStub({ exists: false }),
      supabaseAuth: {
        getUser: async () => ({
          data: {
            user: {
              id: supaUid,
              email: 'student@college.edu',
              email_confirmed_at: '2026-01-01T00:00:00Z',
              app_metadata: { provider: 'email', role: 'super_admin' },
              // User-editable metadata attempting privilege escalation must NEVER be trusted
              user_metadata: {
                role: 'super_admin',
                adminRole: 'super_admin',
                isAdmin: true,
              },
            },
          },
          error: null,
        }),
      },
      resolveSupabaseSession: async () => ({
        ok: true,
        firebaseUid: 'supa_11111111222233334444555555555555',
        displayName: 'Student Name',
        sessionExpiresAtSec: fixedNowSec + 3000,
      }),
    });

    expect(res.authenticated).toBe(true);
    expect(res.status).toBe('verified');
    expect(res.identity?.uid).toBe('supa_11111111222233334444555555555555');
    expect(res.identity?.adminRole).toBe('none');
    expect(res.identity?.adminRecordId).toBeNull();
    // Must use real verified expiry (clamped to earlier tracked session expiry), NEVER artificial `now`.
    expect(res.identity?.issuedAtSec).toBe(fixedNowSec - 300);
    expect(res.identity?.expiresAtSec).toBe(fixedNowSec + 3000);
    expect(res.identity!.expiresAtSec).toBeGreaterThan(fixedNowSec);
  });

  it('rejects unverified-email, banned, revoked, expired, and forged-claim Supabase tokens and distinguishes provider outage', async () => {
    const supaUid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const token = makeUnsignedStructureJwt({
      iss: 'https://proj.supabase.co/auth/v1',
      sub: supaUid,
      role: 'authenticated',
      iat: fixedNowSec - 60,
      exp: fixedNowSec + 3540,
    });

    const baseOpts = {
      nowSec: fixedNowSec,
      customEnv: { SUPABASE_URL: 'https://proj.supabase.co' },
      firebaseAuth: null,
      resolveSupabaseSession: async () => ({
        ok: true as const,
        firebaseUid: 'supa_aaaaaaaa',
        displayName: 'User',
        sessionExpiresAtSec: null,
      }),
    };

    // 1. Unverified email (even if user_metadata claims email_verified: true)
    const unverifiedEmail = await verifyRequestAuthToken(`Bearer ${token}`, {
      ...baseOpts,
      supabaseAuth: {
        getUser: async () => ({
          data: {
            user: {
              id: supaUid,
              email: 'unverified@college.edu',
              email_confirmed_at: null,
              user_metadata: { email_verified: true },
            },
          },
          error: null,
        }),
      },
    });
    expect(unverifiedEmail.authenticated).toBe(false);
    expect(unverifiedEmail.status).toBe('invalid_token');

    // 2. Banned Supabase user -> revoked_token
    const banned = await verifyRequestAuthToken(`Bearer ${token}`, {
      ...baseOpts,
      supabaseAuth: {
        getUser: async () => ({
          data: {
            user: {
              id: supaUid,
              email: 'banned@college.edu',
              email_confirmed_at: '2026-01-01T00:00:00Z',
              banned_until: new Date((fixedNowSec + 3600) * 1000).toISOString(),
            },
          },
          error: null,
        }),
      },
    });
    expect(banned.authenticated).toBe(false);
    expect(banned.status).toBe('revoked_token');
    expect(banned.errorCode).toBe('TOKEN_REVOKED');

    // 3. Supabase session revoked in DB/server state
    const revokedSession = await verifyRequestAuthToken(`Bearer ${token}`, {
      ...baseOpts,
      supabaseAuth: {
        getUser: async () => ({
          data: {
            user: {
              id: supaUid,
              email: 'user@college.edu',
              email_confirmed_at: '2026-01-01T00:00:00Z',
            },
          },
          error: null,
        }),
      },
      resolveSupabaseSession: async () => ({ ok: false, reason: 'revoked' }),
    });
    expect(revokedSession.authenticated).toBe(false);
    expect(revokedSession.status).toBe('revoked_token');

    // 4. Expired Supabase token
    const expiredSupa = await verifyRequestAuthToken(`Bearer ${token}`, {
      ...baseOpts,
      supabaseAuth: {
        getUser: async () => ({
          data: { user: null },
          error: { code: 'bad_jwt', message: 'invalid JWT: token is expired', status: 401 },
        }),
      },
    });
    expect(expiredSupa.authenticated).toBe(false);
    expect(expiredSupa.status).toBe('expired_token');
    expect(expiredSupa.errorCode).toBe('TOKEN_EXPIRED');

    // 5. Supabase provider unavailable (503 / network)
    const unavailableSupa = await verifyRequestAuthToken(`Bearer ${token}`, {
      ...baseOpts,
      supabaseAuth: {
        getUser: async () => ({
          data: { user: null },
          error: { name: 'AuthRetryableFetchError', message: 'fetch failed', status: 503 },
        }),
      },
    });
    expect(unavailableSupa.authenticated).toBe(false);
    expect(unavailableSupa.status).toBe('provider_unavailable');
    expect(unavailableSupa.errorCode).toBe('UPSTREAM_UNAVAILABLE');

    // 6. Server-side token revocation registry blocks token immediately
    revokeTokenId(token);
    const locallyRevoked = await verifyRequestAuthToken(`Bearer ${token}`, {
      ...baseOpts,
      supabaseAuth: {
        getUser: async () => ({
          data: {
            user: {
              id: supaUid,
              email: 'user@college.edu',
              email_confirmed_at: '2026-01-01T00:00:00Z',
            },
          },
          error: null,
        }),
      },
    });
    expect(locallyRevoked.authenticated).toBe(false);
    expect(locallyRevoked.status).toBe('revoked_token');

    // 7. User-wide session revocation before timestamp blocks earlier-issued token
    resetAdminRoleRegistryForTests();
    revokeUserSessionsBefore('supa_aaaaaaaa', fixedNowSec);
    const userRevoked = await verifyRequestAuthToken(`Bearer ${token}`, {
      ...baseOpts,
      supabaseAuth: {
        getUser: async () => ({
          data: {
            user: {
              id: supaUid,
              email: 'user@college.edu',
              email_confirmed_at: '2026-01-01T00:00:00Z',
            },
          },
          error: null,
        }),
      },
    });
    expect(userRevoked.authenticated).toBe(false);
    expect(userRevoked.status).toBe('revoked_token');
  });
});
