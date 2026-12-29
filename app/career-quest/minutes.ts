import type {Day} from './plan'

export function challengeDays(activity:string, logs:Record<string,Day>, from:string, until:string){
 const result:Record<string,number>={}
 for(const [date,day] of Object.entries(logs)){
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||date<from||date>until||!day)continue
  let sum=0
  for(const [name,entry] of Object.entries(day)){
   const match=activity==='Networking'||(activity==='Projects'?/^projects?$|^hackathons?$/i.test(name):activity==='Coding'&&/^coding$/i.test(name))
   if(match&&Number.isInteger(entry?.minutes)&&entry.minutes>0)sum+=entry.minutes
  }
  if(sum>0&&sum<=1440)result[date]=sum
 }
 return result
}
