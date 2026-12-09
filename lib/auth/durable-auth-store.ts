import { createHash } from 'node:crypto';
import { createServerSupabaseClient } from '@/lib/database/supabase-server';
import type { ProfileRow } from '@/lib/database/types/database-types';

export const authTokenDigest = (token: string) => createHash('sha256').update(token).digest('hex');
export function requiresDurableAuthStore(customDb?: unknown): boolean {
  return !customDb && process.env.NODE_ENV !== 'test';
}
function store(env?: Record<string,string|undefined>) {
  const client = createServerSupabaseClient({useServiceRole:true,customEnv:env});
  if (!client) throw Object.assign(new Error('AUTH_PERSISTENCE_UNAVAILABLE'),{code:'AUTH_PERSISTENCE_UNAVAILABLE'});
  return client;
}
function failure(error: {message?: string} | null): never {
  const code = ['AUTH_IDENTITY_CONFLICT','AUTH_ACCOUNT_INACTIVE','AUTH_UNVERIFIED_EXISTING_ACCOUNT_LINK_BLOCKED','AUTH_SESSION_REVOKED','AUTH_UNVERIFIED_EMAIL'].find(c => error?.message?.includes(c)) || 'AUTH_PERSISTENCE_UNAVAILABLE';
  throw Object.assign(new Error(code), {code});
}
export async function linkDurableIdentity(input: {supabaseUserId:string;email:string;displayName?:string|null;authMethod:'email_otp'|'google';verifiedLegacyFirebaseUid?:string|null}) {
  const {data,error} = await store().rpc('eligibleiq_link_verified_identity',{p_supa:input.supabaseUserId,p_email:input.email,p_name:input.displayName??null,p_method:input.authMethod,p_legacy_uid:input.verifiedLegacyFirebaseUid??null});
  if(error || !data?.profile || !data?.identityLink) failure(error);
  return data;
}
export async function createDurableSession(input:{sessionId:string;firebaseUid:string;supabaseUserId:string;authMethod:string;accessToken:string;refreshToken:string;accessExpiresAtMs:number;refreshExpiresAtMs:number;previousRefreshToken?:string}) {
  const {error}=await store().rpc('eligibleiq_create_auth_session',{p_id:input.sessionId,p_uid:input.firebaseUid,p_supa:input.supabaseUserId,p_method:input.authMethod,p_access_hash:authTokenDigest(input.accessToken),p_refresh_hash:authTokenDigest(input.refreshToken),p_expires:new Date(input.accessExpiresAtMs).toISOString(),p_refresh_expires:new Date(input.refreshExpiresAtMs).toISOString(),p_previous_refresh_hash:input.previousRefreshToken?authTokenDigest(input.previousRefreshToken):null});
  if(error) failure(error);
}
export interface DurableSessionRow {session_id:string;firebase_uid:string;supabase_user_id:string;auth_method:'email_otp'|'google';status:string;expires_at:string;refresh_expires_at:string}
export async function readDurableSession(token:string,kind:'access'|'refresh'='access',env?:Record<string,string|undefined>):Promise<DurableSessionRow|null> {
  const {data,error}=await store(env).from('auth_session_records').select('session_id,firebase_uid,supabase_user_id,auth_method,status,expires_at,refresh_expires_at').eq(kind==='access'?'access_token_hash':'refresh_token_hash',authTokenDigest(token)).maybeSingle();
  if(error) failure(error);return data as DurableSessionRow|null;
}
export async function readDurableSessionProfile(row:DurableSessionRow,email:string,env?:Record<string,string|undefined>):Promise<ProfileRow|null>{
  const client=store(env);
  const {data:link,error:le}=await client.from('user_identity_links').select('firebase_uid,supabase_user_id,verified_email,email_verified').eq('firebase_uid',row.firebase_uid).eq('supabase_user_id',row.supabase_user_id).maybeSingle();
  if(le)failure(le);
  if(!link?.email_verified||link.verified_email.toLowerCase()!==email.toLowerCase())return null;
  const {data,error}=await client.from('profiles').select('*').eq('firebase_uid',row.firebase_uid).maybeSingle();
  if(error)failure(error);
  if(!data||!data.email_verified||data.account_status!=='active'||data.email.toLowerCase()!==email.toLowerCase())return null;
  return data as ProfileRow;
}
export async function revokeDurableSession(token:string,kind:'access'|'refresh',reason:string,env?:Record<string,string|undefined>){
  const {error}=await store(env).from('auth_session_records').update({status:'revoked',revoked_at:new Date().toISOString(),revoke_reason:reason}).eq(kind==='access'?'access_token_hash':'refresh_token_hash',authTokenDigest(token)).eq('status','active');
  if(error)failure(error);
}
