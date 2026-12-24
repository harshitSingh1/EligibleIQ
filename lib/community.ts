export const topics = ['First job','Career advice','Hidden opportunity','Outreach','Resource','Feedback'];
export type Post = {id:string; topic:string; title:string; body:string; date:number};
export type Entry = Post & {consent:boolean; status:'Pending'|'Published'|'Reviewed'; version:number; original:string; originalTitle:string};
export function content(input:Partial<Post>){
  const title = typeof input?.title==='string'?input.title.trim():'';
  const body = typeof input?.body==='string'?input.body.trim():'';
  if(title.length<3 || title.length>100 || body.length<20 || body.length>3000) return null;
  return {title,body};
}
export function approved(entry:Entry):Post|null {
  if(entry.consent!==true || entry.status!=='Published') return null;
  const {id,topic,title,body,date}=entry;
  return {id,topic,title,body,date};
}
