import type { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from './request-auth';
import type { TokenVerificationResult } from './auth-service';
import { AUTH_COOKIE_NAMES } from '@/lib/auth/supabase-auth-server';
import { resolveTrustedRequestOrigin } from '@/lib/auth/callback-security';

/** Bearer auth for Firebase; HttpOnly session cookie for Supabase.
 * Cookie mutations require an exact trusted same-origin request. */
export async function verifyStudentRequest(req:NextRequest):Promise<TokenVerificationResult>{
  const bearer=req.headers.get('authorization');
  if(bearer)return verifyRequestAuthToken(bearer);
  const token=req.cookies.get(AUTH_COOKIE_NAMES.accessToken)?.value;
  if(!token)return verifyRequestAuthToken(null);
  if(!['GET','HEAD','OPTIONS'].includes(req.method)){
    const expected=resolveTrustedRequestOrigin({nextUrlOrigin:req.nextUrl.origin,forwardedProto:req.headers.get('x-forwarded-proto'),forwardedHost:req.headers.get('x-forwarded-host'),hostHeader:req.headers.get('host')});
    let origin=req.headers.get('origin');
    if(!origin){try{origin=new URL(req.headers.get('referer')||'').origin;}catch{origin=null;}}
    if(!origin||origin!==expected||req.headers.get('sec-fetch-site')==='cross-site')return {authenticated:false,status:'invalid_token',identity:null,errorCode:'UNAUTHENTICATED',errorMessage:'Cross-origin cookie mutation rejected.'} as TokenVerificationResult;
  }
  return verifyRequestAuthToken('Bearer '+token);
}
