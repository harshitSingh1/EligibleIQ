import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import {
  listStudentApplicationsWithTombstones,
  saveStudentApplication,
  removeStudentApplication,
  StudentPersistenceError,
} from '@/lib/backend/services/student-persistence';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
} from '@/lib/backend/core/api-utils';

async function handle(req: NextRequest) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('student_apps');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', {
      requestId,
    });
  }
  try {
    if (req.method === 'GET') {
      const result = await listStudentApplicationsWithTombstones(auth.identity);
      return jsonSuccess(
        {
          uid: auth.identity.uid,
          applications: result.applications,
          deletedOpportunityIds: result.deletedApplicationTombstones.map(
            (t) => t.opportunityId
          ),
          deletedApplicationTombstones: result.deletedApplicationTombstones,
        },
        { requestId }
      );
    }
    if (req.method === 'DELETE') {
      const tombstone = await removeStudentApplication(
        auth.identity,
        req.nextUrl.searchParams.get('opportunityId') || ''
      );
      return jsonSuccess(
        { removed: true, tombstone },
        { requestId }
      );
    }
    const parsed = await parseBoundedJsonBody<Record<string, unknown>>(
      req,
      32 * 1024
    );
    if (!parsed.ok) return jsonError(parsed.code, parsed.message, { requestId });
    const application = await saveStudentApplication(auth.identity, parsed.data);
    return jsonSuccess(
      {
        application,
        skippedDeleted: application === null,
      },
      { requestId }
    );
  } catch (error) {
    return error instanceof StudentPersistenceError
      ? jsonError(error.code, error.message, { requestId })
      : jsonError(
          'UPSTREAM_UNAVAILABLE',
          'Application data operation unavailable.',
          { requestId }
        );
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}

export async function DELETE(req: NextRequest) {
  return handle(req);
}
