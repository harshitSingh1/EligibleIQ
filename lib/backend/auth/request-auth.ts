/**
 * Production request authentication. Provider verification is mandatory.
 * Deterministic JWT fixtures and unverified client role claims are never accepted.
 */
import { createClient } from '@supabase/supabase-js';
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { isNonPlaceholderSecret } from '@/lib/backend/config/env';
import type { AdminRole } from '@/lib/admin/admin-engine';
import type { TokenVerificationResult, VerifiedServerIdentity } from './auth-service';

const validRoles = new Set(['super_admin', 'admin', 'moderator', 'viewer']);
const reject = (status: TokenVerificationResult['status'] = 'invalid_token'): TokenVerificationResult => ({
  authenticated: false,
  status,
  identity: null,
  errorCode: status === 'expired_token' ? 'TOKEN_EXPIRED' : status === 'revoked_token' ? 'TOKEN_REVOKED' : 'UNAUTHENTICATED',
  errorMessage: 'A valid provider-verified authentication token is required.',
});

async function resolveAdminRole(uid: string, emailVerified: boolean, signedClaim?: unknown): Promise<AdminRole> {
  if (!emailVerified) return 'none';
  try {
    const db = getFirebaseAdminFirestore();
    if (!db) return 'none';
    const doc = await db.collection('admins').doc(uid).get();
    if (doc.exists) {
      const role = doc.get('role');
      return doc.get('status') === 'active' && typeof role === 'string' && validRoles.has(role)
        ? role as AdminRole : 'none';
    }
    // Only a cryptographically verified Firebase custom claim can grant a role
    // when the server-owned admin registry has no record for this identity.
    return typeof signedClaim === 'string' && validRoles.has(signedClaim) ? signedClaim as AdminRole : 'none';
  } catch {
    return 'none';
  }
}

function accepted(identity: VerifiedServerIdentity): TokenVerificationResult {
  return { authenticated: true, status: 'verified', identity };
}

export async function verifyRequestAuthToken(header: string | null | undefined): Promise<TokenVerificationResult> {
  if (!header?.toLowerCase().startsWith('bearer ')) return reject('missing_token');
  const token = header.slice(7).trim();
  if (!token || token.length > 16384 || token.endsWith('.sig_verified_maukaloop')) return reject();
  try {
    const auth = getFirebaseAdminAuth();
    if (auth) {
      const verified = await auth.verifyIdToken(token, true);
      const emailVerified = verified.email_verified === true;
      const role = await resolveAdminRole(verified.uid, emailVerified, verified.adminRole);
      return accepted({
        uid: verified.uid,
        email: verified.email ?? null,
        emailVerified,
        displayName: typeof verified.name === 'string' ? verified.name : null,
        issuedAtSec: verified.iat,
        expiresAtSec: verified.exp,
        adminRole: role,
        adminRecordId: role === 'none' ? null : verified.uid,
      });
    }
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
    if (code === 'auth/id-token-expired') return reject('expired_token');
    if (code === 'auth/id-token-revoked' || code === 'auth/user-disabled') return reject('revoked_token');
    // A token may belong to the configured Supabase provider instead.
  }

  // The existing identity bridge is consulted only AFTER live Supabase Auth
  // validates the supplied access token and confirms the email.
  try {
    const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!isNonPlaceholderSecret(url) || !isNonPlaceholderSecret(key)) return reject();
    const client = createClient(url!, key!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user?.id || !data.user.email || !data.user.email_confirmed_at) return reject();
    const { inspectServerSession } = await import('@/lib/auth/supabase-auth-server');
    const result = await inspectServerSession({ accessToken: token });
    if (!result.authenticated || !result.session || result.session.supabaseUserId !== data.user.id) return reject();
    const uid = result.session.firebaseUid;
    if (!uid) return reject();
    const role = await resolveAdminRole(uid, true);
    // The provider already validated expiry. Do not derive trusted role or identity
    // from the raw JWT or user-editable Supabase metadata.
    const now = Math.floor(Date.now() / 1000);
    return accepted({
      uid,
      email: data.user.email,
      emailVerified: true,
      displayName: result.session.displayName ?? null,
      issuedAtSec: now,
      expiresAtSec: now,
      adminRole: role,
      adminRecordId: role === 'none' ? null : uid,
    });
  } catch {
    return reject();
  }
}
