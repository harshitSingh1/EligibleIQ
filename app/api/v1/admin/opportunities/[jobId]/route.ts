import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { requireServerAdminPermission } from '@/lib/backend/auth/auth-service';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { removeJob } from '@/lib/catalogue/job-maintenance';

export async function DELETE(req:Request,context:{params:Promise<{jobId:string}>}) {
  const auth=await verifyRequestAuthToken(req.headers.get('authorization'));
  const access=requireServerAdminPermission(auth,'delete_opportunity');
  if(!access.allowed) return new Response(null,{status:auth.authenticated?403:401});
  const {jobId}=await context.params;
  if(!/^[\w.-]{1,180}$/.test(jobId)||/^\.+$/.test(jobId)) return new Response(null,{status:400});
  const db=getFirebaseAdminFirestore();
  if(!db) return new Response(null,{status:503});
  return new Response(null,{status:await removeJob(db,jobId,access.identity)?204:404});
}
