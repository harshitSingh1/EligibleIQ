export const goals=['First internship','First job','Career switch','Build skills','Research','Competitive exams','Freelancing','Start a company','Explore careers','Other']
export const tracks=['Student','Fresher','Working · 0–2 years']
export const areas=['Coding','Projects','Learning','Applications','Interviews','Hackathons','Networking','Research','Academics','Freelancing','Mock tests','Customer discovery','Portfolio','Practice']
export const today=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
export type Entry={minutes:number,count:number,note:string}
export type Day=Record<string,Entry>
export type State={resolutions?:Record<string,{text:string,done:boolean}>,stageFlow?:boolean,answers:string[],step:number,stage:string,tech:boolean,days:Record<string,Day>,seen:number[],saved:number[],project?:number,done:string[],custom:string[],rest:string[],activeDays:number,checked?:string,goalName?:string,reviews?:Record<string,{date:string,value:string}>}
export function plan(goal:string,tech:boolean){
 const skill=tech?'Coding':'Practice'
 const paths:Record<string,string[]>={
 'First internship':['Projects',skill,'Applications','Hackathons'],
 'First job':['Applications','Interviews',skill,'Projects'],
 'Career switch':['Interviews','Applications','Learning','Networking'],
 'Build skills':[skill,'Projects','Learning','Practice'],
 Research:['Research','Academics','Applications','Networking'],
 'Competitive exams':['Academics','Mock tests','Practice','Learning'],
 Freelancing:['Freelancing','Portfolio','Networking','Projects'],
 'Start a company':['Customer discovery','Projects','Networking','Learning'],
 }
 return [...new Set(paths[goal]||['Learning','Projects','Networking','Practice'])]
}
export const prompts={
 course:['Have you completed a certification in the last 3 months?','You have a recent example of learning independently. In interviews, connect the course to a decision you made using what you learned.','Choose a skill that keeps coming up in roles you want. Try a lesson before paying for a certificate.'],
 project:['Have you built a project in the last 3 months?','That gives you an interview story. What surprised you when someone used it? Your answer shows how you solve real problems.','One small build every three months gives you time to learn, test and finish something you can show. Here’s an idea to try.'],
 event:['Have you joined a hackathon, competition or other opportunity in the last 4 months?','Even without a win, your build can go on your résumé. A prize adds an achievement. Ask judges or sponsors for feedback and, where appropriate, a referral. If people keep using it, you may have a startup idea.','A team and a deadline can help you finish a portfolio project, meet potential mentors and get feedback. Browse these platforms for your next event.'],
 dsa:['Are you following a DSA series or practice sheet?','Stick with one series and solve a fresh problem each week without hints. Use these practice sites alongside your current plan.','If coding interviews are part of your goal, start with Striver’s A2Z sheet or Chai aur Code. Pick one practice site and set a pace you can keep.'],
 applied:['How many jobs did you apply for today?','You’ve put yourself in the running. Compare which roles lead to calls before increasing your daily target.','It’s fine to skip a day. When you’re ready, look for roles that fit your experience and location.'],
 replies:['Did you receive an interview invitation in the last month?','Something in your application caught attention. Look for the experience those roles have in common.','Hiring timelines vary. A quiet inbox is a reason to check role fit before sending a bigger batch.'],
 interview:['Have you had a mock or real interview this month?','You now know what feels different under time pressure. Spend your next session on the part that slowed you down.','One practice round with a friend can reveal whether you need subject practice or more time explaining your reasoning.'],
 work:['Have you owned a measurable outcome at work this quarter?','You can explain what changed because of your decisions. Keep confidential details out of any interview examples.','Consider which team problem you could own from diagnosis to measuring the result.'],
 network:['Have you spoken to someone in your target role this month?','You have a first-hand view of the job. Compare it with the expectations in recent listings.','A short conversation with someone in the role can tell you which skills they actually use.'],
}
export function questions(s:State){
 if(s.stage===tracks[1])return ['applied','replies','project','interview'] as const
 if(s.stage===tracks[2])return ['work','network','applied','interview'] as const
 return ['course','project','event','dsa'] as const
}
export function question(s:State){
 const key=questions(s)[s.step-1]
 const value=s.step===0?s.stage:s.answers[s.step+1]||''
 const positive=value==='Yes'||Number(value)>0
 return {key,value,positive,numeric:key==='applied',title:s.step===0?'Where are you right now?':prompts[key]?.[0],feedback:s.step===0?['We’ll look at what you’ve learned, built and tried alongside college.','Let’s look at your applications, projects and interview experience.','We’ll focus on your impact at work and your next move.'][tracks.indexOf(s.stage)]:prompts[key]?.[positive?1:2]}
}
export function period(kind:string,offset:number,now=new Date()){
 const d=new Date(now.getFullYear(),now.getMonth(),now.getDate(),12)
 const months=kind==='Year'?12:kind==='Quarter'?3:1
 if(kind==='Week')d.setDate(d.getDate()-(d.getDay()+6)%7+7*offset)
 else d.setMonth(Math.floor(d.getMonth()/months)*months+offset*months,1)
 const start=today(d)
 if(kind==='Week')d.setDate(d.getDate()+7)
 else d.setMonth(d.getMonth()+months)
 return [start,today(d)]
}
