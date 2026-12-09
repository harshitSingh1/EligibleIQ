import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest, NextResponse } from 'next/server';
import { INITIAL_ORGANIZATION_MEMBERSHIPS } from '@/lib/organizations/organization-engine';
import {
  deleteVerificationDocument,
  downloadVerificationDocumentWithFirebaseBucketSync,
  generateAuthorizedDownloadLink,
  generateRequestId,
  getVerificationStorageAvailability,
  jsonError,
  jsonSuccess,
  listOrganizationVerificationDocuments,
  parseBoundedJsonBody,
  uploadVerificationDocumentWithFirebaseBucketSync,
} from '@/lib/backend';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('vdoc_get');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const sp = req.nextUrl.searchParams;
  const downloadToken = sp.get('downloadToken');
  const documentId = sp.get('documentId');
  const format = sp.get('format');

  // 1. If a signed downloadToken is provided, verify signature + expiry + live RBAC + tenant boundary
  if (downloadToken) {
    const verified = await downloadVerificationDocumentWithFirebaseBucketSync({
      token: downloadToken,
      authResult,
      memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
      expectedOrganizationId: organizationId,
    });
    if (!verified.ok) {
      return jsonError(verified.errorCode, verified.message, { requestId });
    }

    if (format === 'binary') {
      return new NextResponse(Buffer.from(verified.contentBytes), {
        status: 200,
        headers: {
          'Content-Type': verified.document.mimeType,
          'Content-Length': String(verified.contentBytes.byteLength),
          'Content-Disposition': `attachment; filename="${verified.document.originalFileName}"`,
          'Cache-Control': 'private, no-store, max-age=0',
          'X-Content-Type-Options': 'nosniff',
          'X-Request-Id': requestId,
        },
      });
    }

    return jsonSuccess(
      {
        document: verified.document,
        accessGranted: true,
        binarySizeBytes: verified.contentBytes.byteLength,
        base64Content: Buffer.from(verified.contentBytes).toString('base64'),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  // 2. If a documentId is provided without token, issue a short-lived signed download link
  if (documentId) {
    const linkRes = generateAuthorizedDownloadLink({
      authResult,
      documentId,
      memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
      expectedOrganizationId: organizationId,
    });
    if (!linkRes.ok) {
      return jsonError(linkRes.errorCode, linkRes.message, { requestId });
    }
    return jsonSuccess(
      {
        downloadUrl: linkRes.downloadUrl,
        token: linkRes.token,
        expiresAtIso: linkRes.expiresAtIso,
        document: linkRes.document,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  // 3. Otherwise list verification documents for this organization (Owner/Admin or Moderator only)
  const listRes = listOrganizationVerificationDocuments({
    authResult,
    organizationId,
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
  });

  if (!listRes.ok) {
    return jsonError(listRes.errorCode, listRes.message, { requestId });
  }

  const storageAvailability = getVerificationStorageAvailability();
  return jsonSuccess(
    {
      documents: listRes.documents,
      storageAvailable: storageAvailability.available,
      storageAvailability,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('vdoc_up');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const parsed = await parseBoundedJsonBody<{
    originalFileName?: string;
    declaredMimeType?: string;
    base64Content?: string;
    verificationRequestId?: string;
    replaceDocumentId?: string;
  }>(req, 7 * 1024 * 1024); // Allow up to ~7MB JSON wrapper for 5MB binary base64

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const base64Str = String(parsed.data.base64Content || '');
  const contentBytes = Buffer.from(base64Str, 'base64');

  const uploadRes = await uploadVerificationDocumentWithFirebaseBucketSync({
    authResult,
    organizationId,
    verificationRequestId:
      String(parsed.data.verificationRequestId || '') ||
      `vreq_${organizationId}`,
    originalFileName: String(parsed.data.originalFileName || 'document.pdf'),
    declaredMimeType: String(parsed.data.declaredMimeType || ''),
    sizeBytes: contentBytes.byteLength,
    contentBytes: new Uint8Array(contentBytes),
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
    replaceDocumentId: parsed.data.replaceDocumentId,
  });

  if (!uploadRes.ok) {
    return jsonError(uploadRes.errorCode, uploadRes.message, { requestId });
  }

  return jsonSuccess(
    {
      document: uploadRes.document,
      storageStatusNote: uploadRes.storageStatusNote,
    },
    { status: 201, requestId, cacheStatus: 'BYPASS' }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('vdoc_del');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const documentId = req.nextUrl.searchParams.get('documentId') || '';

  if (!documentId) {
    return jsonError(
      'VALIDATION_ERROR',
      'Query parameter "documentId" is required to delete a verification document.',
      { requestId }
    );
  }

  const delRes = deleteVerificationDocument({
    authResult,
    documentId,
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
    reason: `Deleted via DELETE /api/v1/organizations/${organizationId}/verification`,
  });

  if (!delRes.ok) {
    return jsonError(delRes.errorCode, delRes.message, { requestId });
  }

  return jsonSuccess(
    { document: delRes.document },
    { requestId, cacheStatus: 'BYPASS' }
  );
}
