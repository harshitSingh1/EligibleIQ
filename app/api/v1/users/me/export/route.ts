import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import { readStudentProfile, listStudentApplicationsWithTombstones, StudentPersistenceError } from '@/lib/backend/services/student-persistence';
import { generateRequestId, jsonError, jsonSuccess } from '@/lib/backend/core/api-utils';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';

export async function GET(req: NextRequest) {
  return handleExport(req);
}

export async function POST(req: NextRequest) {
  return handleExport(req);
}

async function handleExport(req: NextRequest) {
  const requestId = generateRequestId('exp');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  }
  const identity = auth.identity;
  if (!identity.emailVerified) return jsonError('FORBIDDEN', 'Verified identity required.', { requestId });

  try {
    const db = getFirebaseAdminFirestore();
    if (!db) {
      return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Database unavailable.', { requestId });
    }

    const [student, tracker, orgMembershipsSnap, deletionJobSnap] = await Promise.all([
      readStudentProfile(identity).catch(() => null),
      listStudentApplicationsWithTombstones(identity).catch(() => null),
      db.collection('organizationMemberships').where('uid', '==', identity.uid).get().catch(() => ({ docs: [] })),
      db.collection('accountDeletionJobs').doc(identity.uid).get().catch(() => ({ exists: false })),
    ]);

    const orgMemberships = orgMembershipsSnap.docs.map(
      (d: { id: string; data: () => Record<string, unknown> }) => ({ id: d.id, ...d.data() })
    );
    const accountDeletionJob =
      deletionJobSnap.exists && 'data' in deletionJobSnap && typeof deletionJobSnap.data === 'function'
        ? (deletionJobSnap.data() as { status?: string; createdAtMs?: number | null } | undefined) ?? null
        : null;

    const completeAccountExport = Boolean(student && tracker);

    const exportPayload = {
      schemaVersion: 'eligibleiq_student_export_v2',
      exportedAt: new Date().toISOString(),
      scope: 'complete_student_workspace',
      completeAccountExport,
      uid: identity.uid,
      profile: student?.profile ?? null,
      workspace: student?.workspace ?? null,
      applications: tracker?.applications ?? [],
      deletedApplicationTombstones: tracker?.deletedApplicationTombstones ?? [],
      organizationMemberships: orgMemberships,
      accountLifecycle: {
        deletionJobStatus: accountDeletionJob?.status ?? 'none',
        createdAtMs: accountDeletionJob?.createdAtMs ?? null,
      },
      excludedDomains: [
        'authentication_credentials_and_password_hashes',
        'platform_administrative_secrets_and_audit_logs',
        'other_students_data',
        'third_party_access_tokens',
      ],
      privacyNotice: 'Private eligibility passport and passport details remain shielded by default according to account privacy settings.',
    };

    const response = jsonSuccess(exportPayload, { requestId, cacheStatus: 'BYPASS' });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    response.headers.set('Content-Disposition', `attachment; filename="eligibleiq-personal-data-export-${identity.uid}.json"`);
    return response;
  } catch (error) {
    return error instanceof StudentPersistenceError
      ? jsonError(error.code, error.message, { requestId })
      : jsonError('UPSTREAM_UNAVAILABLE', 'Student export unavailable.', { requestId });
  }
}
