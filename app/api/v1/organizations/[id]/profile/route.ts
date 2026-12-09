import {NextRequest} from 'next/server';
import {verifyRequestAuthToken} from '@/lib/backend/auth/request-auth';
import {persistOrganizationMutation,OrganizationPersistenceError} from '@/lib/backend/services/organization-persistence';
import {generateRequestId,jsonError,jsonSuccess,parseBoundedJsonBody} from '@/lib/backend/core/api-utils';
export async function POST(req:NextRequest,context:{params:Promise<{id:string}>}){
 const requestId=req.headers.get('x-request-id')||generateRequestId('org_profile');
 const {id}=await context.params;const auth=await verifyRequestAuthToken(req.headers.get('authorization'));
 if(!auth.authenticated||!auth.identity)return jsonError(auth.errorCode||'UNAUTHENTICATED','Authentication required.',{requestId});
 const parsed=await parseBoundedJsonBody<Record<string,unknown>>(req,32*1024);if(!parsed.ok)return jsonError(parsed.code,parsed.message,{requestId});
 if(parsed.data.action!=='profile'&&parsed.data.action!=='verification')return jsonError('VALIDATION_ERROR','Explicit profile or verification action required.',{requestId});
 try{return jsonSuccess(await persistOrganizationMutation(auth.identity,id,parsed.data,parsed.data.action),{requestId});}
 catch(error){return error instanceof OrganizationPersistenceError?jsonError(error.code,error.message,{requestId}):jsonError('UPSTREAM_UNAVAILABLE','Organization update could not be persisted.',{requestId});}
}
