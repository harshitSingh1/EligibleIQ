import excluded from '../../data/closed-postings.json'

const blocked=new Set<string>(excluded)
const hosts:Record<string,string>={
 'jobs.lever.co':'lever','boards.greenhouse.io':'greenhouse','job-boards.greenhouse.io':'greenhouse',
 'jobs.ashbyhq.com':'ashby','jobs.smartrecruiters.com':'smartrecruiters'
}
export function postingIdentity(value?:string){
 if(!value)return ''
 try{
  const u=new URL(value),provider=hosts[u.hostname]
  const m=u.pathname.match(/^\/([\w-]+)\/(?:jobs\/)?([\w-]+)(?:\/apply|\/application)?\/?$/)
  if(!provider||!m||['jobs','apply','application'].includes(m[2]))return ''
  const id=provider==='smartrecruiters'?m[2].split('-')[0]:m[2]
  return (provider+':'+m[1]+':'+id).toLowerCase()
 }catch{return ''}
}
export function excludedPosting(o:{id?:string,officialUrl?:string,applicationUrl?:string}){
 return blocked.has('id:'+o.id)||blocked.has(postingIdentity(o.officialUrl))||blocked.has(postingIdentity(o.applicationUrl))
}
export const closedNotice=(s:string)=>/\b(?:no longer accepting applications|(?:position|job|role|vacancy)(?: posting)? (?:has (?:been (?:filled|closed|removed)|expired)|is (?:closed|no longer (?:available|accepting applications)))|applications (?:are|have) (?:now )?closed|job posting you.re looking for might have closed)\b/i.test(s)
