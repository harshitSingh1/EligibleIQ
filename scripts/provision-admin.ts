/**
 * Owner-operated migration only. No HTTP bootstrap route.
 * bun scripts/provision-admin.ts --uid=... --email=... [--apply]
 */
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { createFirestoreAdminRoleRepository, migrateLegacyAdminsToCanonicalRegistry } from '@/lib/backend/auth/admin-role-registry';

async function main() {
  const args = process.argv.slice(2);
  const uid = args.find(a => a.startsWith('--uid='))?.slice(6);
  const email = args.find(a => a.startsWith('--email='))?.slice(8).trim().toLowerCase();
  if (!uid || !email) throw new Error('Provide explicit verified Firebase UID and email.');
  const auth = getFirebaseAdminAuth();
  const firestore = getFirebaseAdminFirestore();
  if (!auth || !firestore) throw new Error('Existing Firebase Admin configuration is required.');
  const target = await auth.getUser(uid);
  if (target.disabled || !target.emailVerified || target.email?.toLowerCase() !== email) throw new Error('Firebase identity is not active and verified or email does not match.');
  const repository = createFirestoreAdminRoleRepository(firestore);
  const result = await migrateLegacyAdminsToCanonicalRegistry({ candidates: [{ uid, email, displayName: target.displayName, role: 'super_admin', emailVerified: true }], mode: args.includes('--apply') ? 'apply' : 'dry_run', options: { roleRegistryRepository: repository } });
  console.log(JSON.stringify({ ok: result.ok, mode: result.mode, backend: result.backend, outcomes: result.entries.map(entry => entry.outcome) }, null, 2));
  if (!result.ok || result.entries.some(entry => entry.outcome === 'skipped_existing_revoked' || entry.outcome === 'rejected_invalid_candidate')) process.exitCode = 1;
}
main().catch(() => { console.error('Admin provisioning refused or unavailable. Check verified identity, target project/database and server credentials.'); process.exitCode = 1; });
