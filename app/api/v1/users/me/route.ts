import { NextRequest } from 'next/server';
import {verifyStudentRequest} from '@/lib/backend/auth/student-request-auth';
import {readStudentProfile,writeStudentProfile,StudentPersistenceError} from '@/lib/backend/services/student-persistence';
import {generateRequestId,jsonError,jsonSuccess,parseBoundedJsonBody} from '@/lib/backend/core/api-utils';
export async function GET(req:NextRequest){
 const requestId=req.headers.get('x-request-id')||generateRequestId('usr');
 const auth=await verifyStudentRequest(req);const identity=auth.identity;
 if(!auth.authenticated||!identity)return jsonError(auth.errorCode||'UNAUTHENTICATED','Authentication required.',{requestId});
 try{return jsonSuccess({identity:{uid:identity.uid,email:identity.email,emailVerified:identity.emailVerified,displayName:identity.displayName,adminRole:identity.adminRole,adminPermissions:identity.adminPermissions||[],roleStorageAvailable:identity.roleStorageAvailable!==false},...await readStudentProfile(identity)},{requestId});}
 catch(error){return error instanceof StudentPersistenceError?jsonError(error.code,error.message,{requestId}):jsonError('UPSTREAM_UNAVAILABLE','Student profile unavailable.',{requestId});}
}
export async function PATCH(req:NextRequest){
 const requestId=req.headers.get('x-request-id')||generateRequestId('usr_upd');
 const auth=await verifyStudentRequest(req);
 if(!auth.authenticated||!auth.identity)return jsonError(auth.errorCode||'UNAUTHENTICATED','Authentication required.',{requestId});
 const parsed=await parseBoundedJsonBody<Record<string,unknown>>(req,64*1024);if(!parsed.ok)return jsonError(parsed.code,parsed.message,{requestId});
 const body=parsed.data.profile;
 if(body!==undefined&&(!body||typeof body!=='object'||Array.isArray(body)))return jsonError('VALIDATION_ERROR','Invalid profile object.',{requestId});
 try{return jsonSuccess(await writeStudentProfile(auth.identity,(body??parsed.data) as Record<string,unknown>),{requestId});}
 catch(error){return error instanceof StudentPersistenceError?jsonError(error.code,error.message,{requestId}):jsonError('UPSTREAM_UNAVAILABLE','Student profile could not be persisted.',{requestId});}
}
