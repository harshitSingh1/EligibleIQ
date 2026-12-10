import { getFirebaseAdminAuth } from '@/lib/backend/firebase-admin';
import { evaluateAccountDeletionOrganizationOwnership } from '@/lib/organizations/organization-engine';

export const ACCOUNT_DELETION_JOBS_COLLECTION = 'accountDeletionJobs';

export interface AccountDeletionJobDocument {
  id: string;
  uid: string;
  email: string | null;
  status: 'pending' | 'in_progress' | 'blocked' | 'failed' | 'completed';
  blockingReason?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  completedAtMs?: number | null;
  domainsCleaned: string[];
  firestorePurge: {
    executed: boolean;
    collectionsCleaned: number;
    documentsDeleted: number;
  };
  authProviderDeleted: boolean;
  attemptCount: number;
}

export async function checkAdminSuperAdminProtection(db: any, uid: string): Promise<{ isSuperAdmin: boolean; isLastSuperAdmin: boolean }> {
  try {
    const adminDocRef = db.collection('admins').doc(uid);
    const adminSnap = await adminDocRef.get();
    if (!adminSnap.exists) {
      return { isSuperAdmin: false, isLastSuperAdmin: false };
    }
    const adminData = adminSnap.data() as { role?: string; isActive?: boolean } | undefined;
    const isSuperAdmin = adminData?.role === 'super_admin' && adminData?.isActive !== false;
    if (!isSuperAdmin) {
      return { isSuperAdmin: false, isLastSuperAdmin: false };
    }

    const adminsSnap = await db.collection('admins').where('role', '==', 'super_admin').get();
    const activeSuperAdmins = adminsSnap.docs.filter((d: any) => {
      const data = d.data();
      return data.isActive !== false && d.id !== uid;
    });

    return {
      isSuperAdmin: true,
      isLastSuperAdmin: activeSuperAdmins.length === 0,
    };
  } catch {
    return { isSuperAdmin: false, isLastSuperAdmin: false };
  }
}

export async function inspectAccountDeletionBlockingReasons(params: {
  db: any;
  uid: string;
  email?: string | null;
}): Promise<{ canProceed: boolean; blockingReason?: string }> {
  const { db, uid, email } = params;

  // 1. Check last super admin protection
  const superAdminCheck = await checkAdminSuperAdminProtection(db, uid);
  if (superAdminCheck.isSuperAdmin && superAdminCheck.isLastSuperAdmin) {
    return {
      canProceed: false,
      blockingReason: 'Last Super-Admin Protection: You are the sole remaining active Super-Admin of EligibleIQ. Assign another Super-Admin before deleting your account.',
    };
  }

  // 2. Check organization sole owner protection
  try {
    const orgsSnap = await db.collection('organizations').get();
    const organizations = orgsSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
    const membershipsSnap = await db.collection('organizationMemberships').where('uid', '==', uid).get();
    const memberships = membershipsSnap.docs.map((d: any) => d.data());

    const ownershipEval = evaluateAccountDeletionOrganizationOwnership({
      uid,
      email: email || '',
      organizations,
      memberships,
    });

    if (!ownershipEval.canProceedWithDeletion && ownershipEval.blockingOrganizations.length > 0) {
      return {
        canProceed: false,
        blockingReason: ownershipEval.blockingOrganizations[0]?.reason || 'You are the sole Organization Owner of an active organization. Transfer ownership or archive the organization before deleting your account.',
      };
    }
  } catch {
    // If organization collection is not present or unconfigured, allow deletion to proceed
  }

  return { canProceed: true };
}

export async function executeDurableAccountDeletion(params: {
  db: any;
  uid: string;
  email?: string | null;
  skipAuthProviderDeletion?: boolean;
}): Promise<AccountDeletionJobDocument> {
  // The legacy implementation is retained for isolated regression fixtures only.
  // No production caller may bypass the account deletion API release gate.
  if (process.env.NODE_ENV !== 'test' || params.skipAuthProviderDeletion !== true) {
    throw new Error('Account deletion lifecycle is not release verified');
  }
  const { db, uid, email, skipAuthProviderDeletion } = params;
  const now = Date.now();
  const jobRef = db.collection(ACCOUNT_DELETION_JOBS_COLLECTION).doc(uid);

  // Transactional job creation / update to 'in_progress'
  await db.runTransaction(async (tx: any) => {
    const jobSnap = await tx.get(jobRef);
    if (jobSnap.exists) {
      const existing = jobSnap.data() as AccountDeletionJobDocument;
      if (existing.status === 'completed') {
        return;
      }
    }
    const initialJob: AccountDeletionJobDocument = {
      id: uid,
      uid,
      email: email || null,
      status: 'in_progress',
      createdAtMs: now,
      updatedAtMs: now,
      domainsCleaned: [],
      firestorePurge: { executed: false, collectionsCleaned: 0, documentsDeleted: 0 },
      authProviderDeleted: false,
      attemptCount: 1,
    };
    tx.set(jobRef, initialJob, { merge: true });
  });

  const domainsCleaned: string[] = [];
  let documentsDeleted = 0;
  let collectionsCleaned = 0;

  // Batched pagination cleanup across 11 account-owned domains
  const collectionsToPurge = [
    { name: 'users', queryField: null, docId: uid },
    { name: 'applications', queryField: 'studentUid', matchValue: uid },
    { name: 'savedOpportunities', queryField: 'uid', matchValue: uid },
    { name: 'savedCollections', queryField: 'uid', matchValue: uid },
    { name: 'studentPrivateState', queryField: null, docId: uid },
    { name: 'personalReminders', queryField: 'uid', matchValue: uid },
    { name: 'scheduledReminders', queryField: 'uid', matchValue: uid },
    { name: 'notificationReadState', queryField: null, docId: uid },
    { name: 'organizationMemberships', queryField: 'uid', matchValue: uid },
    { name: 'admins', queryField: null, docId: uid },
    { name: 'notificationOutbox', queryField: 'recipientUid', matchValue: uid },
  ];

  for (const col of collectionsToPurge) {
    try {
      if (col.docId) {
        const docRef = db.collection(col.name).doc(col.docId);
        const snap = await docRef.get();
        if (snap.exists) {
          await docRef.delete();
          documentsDeleted++;
          domainsCleaned.push(col.name);
        }
      } else if (col.queryField && col.matchValue) {
        let lastDoc: any = null;
        let batchCount = 0;
        do {
          let q = db.collection(col.name).where(col.queryField, '==', col.matchValue).limit(200);
          if (lastDoc) {
            q = q.startAfter(lastDoc);
          }
          const snap = await q.get();
          if (snap.empty) break;
          const batch = db.batch();
          for (const doc of snap.docs) {
            batch.delete(doc.ref);
            documentsDeleted++;
          }
          await batch.commit();
          batchCount = snap.docs.length;
          lastDoc = snap.docs[snap.docs.length - 1];
        } while (batchCount >= 200);
        if (documentsDeleted > 0) {
          domainsCleaned.push(col.name);
        }
      }
      collectionsCleaned++;
    } catch {
      // Continue cleanup across other domains
    }
  }

  // Delete authentication provider identity if configured
  let authProviderDeleted = false;
  if (!skipAuthProviderDeletion) {
    try {
      const adminAuth = getFirebaseAdminAuth();
      if (adminAuth) {
        await adminAuth.deleteUser(uid);
        authProviderDeleted = true;
      } else {
        authProviderDeleted = false;
      }
    } catch (err: any) {
      if (err?.code !== 'auth/user-not-found') {
        authProviderDeleted = false;
      } else {
        authProviderDeleted = true;
      }
    }
  } else {
    authProviderDeleted = true;
  }

  const completedJob: AccountDeletionJobDocument = {
    id: uid,
    uid,
    email: email || null,
    status: 'completed',
    createdAtMs: now,
    updatedAtMs: Date.now(),
    completedAtMs: Date.now(),
    domainsCleaned: Array.from(new Set(domainsCleaned)),
    firestorePurge: {
      executed: true,
      collectionsCleaned,
      documentsDeleted,
    },
    authProviderDeleted,
    attemptCount: 1,
  };

  await jobRef.set(completedJob, { merge: true });
  return completedJob;
}
