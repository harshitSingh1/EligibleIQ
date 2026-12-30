export const statuses=['Online','Available to collaborate','Need help','Completed for today']
export const reactions=['🔥','❤️','👏','💪','🚀']
export type Mission={ask?:string,body?:string,heading:string,paragraph:string,bullets:string[],links:string[]}
export type Social={note?:string,until?:number,status?:string,statusDay?:string,vote?:string,voteDay?:string}
export function parseMission(input:Record<string,string>):Mission|null{
 if(typeof input.body==='string'){
  if(input.ask!==undefined&&typeof input.ask!=='string')return null
  const ask=input.ask?.trim()
  if(ask&&(ask.length>180||/[\r\n]/.test(ask)))return null
  const body=input.body.trim()
  const links=body.match(/https?:\/\/[^\s)]+/gi)||[]
  if(!body||new TextEncoder().encode(JSON.stringify({body})).length>1500||links.length>5)return null
  for(const link of links){
   try{const url=new URL(link);if(url.protocol!=='https:'||url.username||url.password)return null}catch{return null}
  }
  return {body,...(ask?{ask}:{}),heading:'',paragraph:'',bullets:[],links:[]}
 }
 const {heading,paragraph,bullets,links}=input
 if(![heading,paragraph,bullets,links].every(x=>typeof x==='string')||!heading.trim()||heading.length>100||paragraph.length>500)return null
 const lines=(v:string)=>v.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
 const mission={heading:heading.trim(),paragraph:paragraph.trim(),bullets:lines(bullets),links:lines(links)}
 if(mission.links.length>5||mission.bullets.length>10||new TextEncoder().encode(JSON.stringify(mission)).length>1500)return null
 for(const link of mission.links){
  try{
   const u=new URL(link)
   if(u.protocol!=='https:'||u.username||u.password)return null
  }catch{return null}
 }
 return mission
}
export function publicActivity(m:Social,day:string,now:number,online:boolean){
 const status=m.status==='Completed for today'&&m.statusDay!==day?'':m.status
 return {status:status||(online?'Online':''),note:(m.until||0)>now?m.note:'',until:m.until||0}
}
export function tally(members:Record<string,Social>,day:string){
 const counts=reactions.map(()=>0)
 for(const m of Object.values(members)){
  const i=reactions.indexOf(m.vote||'')
  if(m.voteDay===day&&i>=0)counts[i]++
 }
 return counts
}
