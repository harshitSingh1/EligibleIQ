import type { CanonicalAppIdentity } from '@/lib/auth/auth-types';
import { auth } from '@/lib/firebase';

export async function studentApiRequest<T>(identity:CanonicalAppIdentity,path:string,method:'GET'|'POST'|'PATCH'|'DELETE'='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
 if(!identity.authenticated||!identity.emailVerified||!identity.canonicalUid)throw new Error('Verified sign-in required.');
 const headers:Record<string,string>={'X-Expected-Account-Uid':identity.canonicalUid};
 if(identity.kind==='firebase'){
   const current=auth?.currentUser;
   if(!current||current.uid!==identity.canonicalUid)throw new Error('Account changed.');
   headers.Authorization='Bearer '+await current.getIdToken();
   if(auth?.currentUser?.uid!==current.uid)throw new Error('Account changed.');
 }else if(identity.kind!=='supabase')throw new Error('Verified session required.');
 if(body!==undefined)headers['Content-Type']='application/json';
 const response=await fetch(path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:'same-origin',cache:'no-store',signal});
 const payload=await response.json();
 if(!response.ok||!payload.success)throw new Error(payload.error?.message||'Cloud sync unavailable.');
 return payload.data as T;
}
