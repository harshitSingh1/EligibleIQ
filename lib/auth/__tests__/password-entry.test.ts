import {describe,it,expect} from 'bun:test';
import {NextRequest} from 'next/server';
import {POST} from '@/app/api/v1/auth/password/route';

function send(body:object,origin='https://eligible-iq.vercel.app'){
  return POST(new NextRequest('https://eligible-iq.vercel.app/api/v1/auth/password',{
    method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)
  }));
}
describe('Password entry before provider dispatch',()=>{
  const signup={action:'signup',email:'test@example.invalid',name:'Student',password:'example-only'};
  it('rejects cross-origin requests',async()=>{
    expect((await send(signup,'https://example.invalid')).status).toBe(403);
  });
  it('requires a name and at least ten password characters',async()=>{
    for(const input of [{...signup,name:'  '},{...signup,password:'short'}]){
      const response=await send(input);
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.has('set-cookie')).toBe(false);
      expect(await response.text()).not.toContain(input.password);
    }
  });
});
