import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import { readStudentProfile, listStudentApplicationsWithTombstones, StudentPersistenceError } from '@/lib/backend/services/student-persistence';
import { generateRequestId, jsonError, jsonSuccess } from '@/lib/backend/core/api-utils';

export async function POST(req: NextRequest) {
  const requestId = generateRequestId('exp');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  }
  const identity = auth.identity;
  if (!identity.emailVerified) return jsonError('FORBIDDEN', 'Verified identity required.', { requestId });
  try {
    const [student, tracker] = await Promise.all([
      readStudentProfile(identity),
      listStudentApplicationsWithTombstones(identity),
    ]);
    return jsonSuccess({
      schemaVersion: 'eligibleiq_student_export_v1',
      exportedAt: new Date().toISOString(),
      scope: 'student_workspace',
      completeAccountExport: false,
      excludedDomains: ['organization_memberships', 'authentication_provider_records', 'delivery_history', 'audit_records'],
      uid: identity.uid,
      profile: student.profile,
      applications: tracker.applications,
      workspace: student.workspace,
      deletedApplicationTombstones: tracker.deletedApplicationTombstones,
    }, { requestId, cacheStatus: 'BYPASS' });
  } catch (error) {
    return error instanceof StudentPersistenceError
      ? jsonError(error.code, error.message, { requestId })
      : jsonError('UPSTREAM_UNAVAILABLE', 'Student export unavailable.', { requestId });
  }
}
