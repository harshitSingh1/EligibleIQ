import { NextRequest } from 'next/server';
import {verifyStudentRequest} from '@/lib/backend/auth/student-request-auth';
import {listStudentApplications,saveStudentApplication,removeStudentApplication,StudentPersistenceError} from '@/lib/backend/services/student-persistence';
import {generateRequestId,jsonError,jsonSuccess,parseBoundedJsonBody} from '@/lib/backend/core/api-utils';
async function handle(req:NextRequest){
 const requestId=req.headers.get('x-request-id')||generateRequestId('student_apps');
 const auth=await verifyStudentRequest(req);
 if(!auth.authenticated||!auth.identity)return jsonError(auth.errorCode||'UNAUTHENTICATED','Authentication required.',{requestId});
 try{
  if(req.method==='GET')return jsonSuccess({uid:auth.identity.uid,applications:await listStudentApplications(auth.identity)},{requestId});
  if(req.method==='DELETE'){await removeStudentApplication(auth.identity,req.nextUrl.searchParams.get('opportunityId')||'');return jsonSuccess({removed:true},{requestId});}
  const parsed=await parseBoundedJsonBody<Record<string,unknown>>(req,32*1024);if(!parsed.ok)return jsonError(parsed.code,parsed.message,{requestId});
  return jsonSuccess({application:await saveStudentApplication(auth.identity,parsed.data)},{requestId});
 }catch(error){return error instanceof StudentPersistenceError?jsonError(error.code,error.message,{requestId}):jsonError('UPSTREAM_UNAVAILABLE','Application data operation unavailable.',{requestId});}
}
export async function GET(req:NextRequest){return handle(req);}
export async function POST(req:NextRequest){return handle(req);}
export async function DELETE(req:NextRequest){return handle(req);}
