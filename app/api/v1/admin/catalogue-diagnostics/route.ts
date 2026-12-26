import {feedCachePath, type FeedIndex} from '@/lib/ingestion/employer-cache';
import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
} from '@/lib/backend/core/api-utils';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { requireServerAdminPermission } from '@/lib/backend/auth/auth-service';
import { collectCatalogueDiagnostics } from '@/lib/admin/catalogue-diagnostics';

export const dynamic = 'force-dynamic';

/**
 * Narrowly scoped, read-only, strictly RBAC-protected catalogue diagnostics endpoint.
 * Returns non-secret aggregate counts and root-cause status across authoritative
 * Firestore collections without exposing document bodies, PII, or credentials.
 */
export async function GET(req: NextRequest) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('adm_diag');
  const authResult = await verifyRequestAuthToken(
    req.headers.get('authorization')
  );

  const permCheck = requireServerAdminPermission(
    authResult,
    'view_admin_dashboard'
  );
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const db = getFirebaseAdminFirestore();
  if (!db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative Firestore storage is currently unavailable.',
      { status: 503, requestId }
    );
  }

  try {
    const diagnostics = await collectCatalogueDiagnostics({ db });
    // Feed health is supplemental. A missing cache must never suppress catalogue health.
    const cache=await Promise.resolve().then(()=>db.doc(feedCachePath).get()).catch(()=>null);
    const data=cache?.data();
    const index=data?.index as FeedIndex|undefined;
    const employerHealth=index ? {
      configured:data?.boardCount,
      rows:Object.entries(index.sources).map(([source,state])=>({source,...state})),
      checked:data?.checked,
      active:data?.active,
    } : undefined;
    return jsonSuccess({...diagnostics,employerHealth}, {
      requestId,
      cacheStatus: 'BYPASS',
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      'Authoritative catalogue diagnostics could not be collected.',
      { status: 503, requestId }
    );
  }
}
