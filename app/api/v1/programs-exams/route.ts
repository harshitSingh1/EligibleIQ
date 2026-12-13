import { NextRequest } from 'next/server';
import { generateRequestId, jsonError, jsonSuccess } from '@/lib/backend';
import {
  loadPublishedExamDefinitionsServer,
  loadPublishedProgramsDirectoryServer,
} from '@/lib/programs-exams/server';

export const dynamic = 'force-dynamic';

/**
 * Public read-only sanitized endpoint serving published+verified recurring programs
 * (with explicitly recorded verified cycles) and examination definitions for the
 * Student Exam Passport, Program Directory, Career Pathways, and Exam-to-Career Hub.
 * Never exposes draft, pending review, archived records, or internal editorial notes.
 */
export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('pub_pe');

  try {
    const [programs, exams] = await Promise.all([
      loadPublishedProgramsDirectoryServer(),
      loadPublishedExamDefinitionsServer(),
    ]);

    return jsonSuccess(
      {
        programs,
        exams,
      },
      { requestId }
    );
  } catch (err) {
    return jsonError(
      'INTERNAL_SERVER_ERROR',
      err instanceof Error ? err.message : 'Unable to load public programs and exams.',
      { requestId }
    );
  }
}
