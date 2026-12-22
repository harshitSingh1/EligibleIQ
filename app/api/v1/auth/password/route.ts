import {NextRequest,NextResponse} from 'next/server';
import {passwordLogin,requestEmailOtpServer,AUTH_COOKIE_NAMES} from '@/lib/auth/supabase-auth-server';

export async function POST(req:NextRequest){
  const reply=(status:number,message:string,next?:string)=>NextResponse.json({message,next},{status,headers:{'Cache-Control':'no-store'}});
  if(req.headers.get('origin')!==req.nextUrl.origin || req.headers.get('content-type')?.split(';')[0]!=='application/json') return reply(403,'Invalid request');
  try {
    const body=await req.json().catch(()=>null);
    const {email,password,action,name}=body||{};
    if(typeof email!=='string'||typeof password!=='string'||!password||password.length>256) return reply(400,'Check your email and password.');
    const ipKey=req.headers.get('x-real-ip')||req.headers.get('x-forwarded-for')?.split(',')[0]||'local';
    if(action==='signup'){
      if(typeof name!=='string'||!name.trim()||name.trim().length>120||password.length<10) return reply(400,'Enter a name and at least 10 password characters.');
      const result=await requestEmailOtpServer({email,ipKey,appOrigin:req.nextUrl.origin,signup:{name:name.trim(),password}});
      const res=reply(result.status,result.success?'Check your email.':'Check your details or try again later.');
      if(result.success&&result.emailVerifier) res.cookies.set(AUTH_COOKIE_NAMES.emailPkceVerifier,result.emailVerifier,{httpOnly:true,secure:req.nextUrl.protocol==='https:',sameSite:'lax',path:'/auth/callback',maxAge:3600});
      return res;
    }
    if(action!=='login') return reply(400,'Invalid request');
    const login=await passwordLogin(email,password,ipKey);
    if(!login) return reply(401,'Check your email and password or use email recovery.');
    const res=reply(200,'Signed in',login.isNewProfile?'/?tab=passport':'/?tab=dashboard');
    for(const cookie of login.setCookieHeaders) res.headers.append('Set-Cookie',cookie);
    return res;
  }catch{return reply(503,'Sign-in is unavailable. Try again shortly.')}
}
