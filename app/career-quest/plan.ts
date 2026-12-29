export const goals=['First internship','First job','Career switch','Build skills','Research','Competitive exams','Freelancing','Start a company','Explore careers','Other']
export const tracks=['Student','Fresher','Working · 0–2 years']
export const areas=['Coding','Projects','Learning','Applications','Interviews','Hackathons','Networking','Research','Academics','Freelancing','Mock tests','Customer discovery','Portfolio','Practice']
export const today=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
export type Entry={minutes:number,count:number,note:string}
export type Day=Record<string,Entry>
export type State={answers:string[],step:number,stage:string,tech:boolean,days:Record<string,Day>,seen:number[],saved:number[],project?:number,done:string[],custom:string[],rest:string[],activeDays:number,checked?:string,goalName?:string,reviews?:Record<string,{date:string,value:string}>}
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
 project:['Built a project in the last three months?','A working demo gives you a concrete interview story about a decision, a trade-off and what happened next.','One project each quarter gives you room to experiment and something recent to show. Pick a problem you care about.'],
 event:['Entered a competition or hackathon in the last four months?','Your submission is portfolio evidence. A prize adds recognition, judges and sponsors can offer feedback or referrals, and real demand could justify a startup.','A team deadline gives you a chance to build, meet collaborators and get feedback, even without winning.'],
 course:['Completed a relevant certification in the last three months?','A credential helps explain your direction when paired with work that uses it.','Only choose a course if it closes a gap in your target field. Check exam fees before enrolling.'],
 dsa:['Following a DSA series or coding practice plan?','Stay with one series. Independently solving a new problem is a better signal than counting videos.','Pick one structured series and a practice site that fits your current level.'],
 applied:['How many roles did you apply for in the last 30 days?','We’ll use this as your starting point for comparing responses.','Your first application can show which skills employers actually ask for.'],
 replies:['How many of those applications led to a call or assessment?','You’re getting through screening. Use those conversations to spot recurring interview topics.','A quiet inbox can reflect timing or fit. Compare requirements across similar roles before increasing volume.'],
 interview:['Had a practice or real interview in the past month?','That gives you a useful baseline for timed practice.','A mock round can separate knowledge gaps from nerves before the next real interview.'],
 work:['Taken ownership of a measurable outcome at work recently?','That gives you a concrete example of impact for your next role.','Look for a problem where you can own a decision and observe the outcome.'],
 network:['Spoken with someone working in your target field recently?','First-hand accounts can reveal expectations a listing leaves out.','A short conversation with a senior can help you test your assumptions about the role.'],
 research:['Worked on a research question recently?','A focused question helps you identify labs working on similar problems.','Compare two recent papers in a field you enjoy and look for an unanswered question.'],
 exam:['How many timed mocks have you taken this month?','Compare accuracy under time pressure across attempts.','One timed attempt can reveal whether speed or subject knowledge needs attention.'],
 client:['Have you spoken to a potential customer this month?','Repeated pain points are useful evidence of demand.','A customer conversation can save weeks spent building the wrong thing.'],
 practice:['Do you have a regular practice routine?','A consistent schedule helps reveal which techniques are working.','Choose a repeatable session length that fits a busy week.']
}
type Key=keyof typeof prompts
export function questions(s:State):Key[]{
 const [g]=s.answers
 if(g==='Research')return ['research','project','network']
 if(g==='Competitive exams')return ['exam','practice','course']
 if(g==='Start a company'||g==='Freelancing')return ['client','project','network']
 if(g==='Build skills')return [s.tech?'dsa':'practice','course','project']
 if(s.stage===tracks[2]||g==='Career switch')return ['work','network','interview']
 if(s.stage===tracks[1]||g==='First job')return ['applied',Number(s.answers[2])?'replies':'project','interview']
 return ['project','event',s.tech?'dsa':'course']
}
export function question(s:State){
 const key=questions(s)[s.step-2]
 const value=s.answers[s.step]||''
 const positive=value==='Yes'||Number(value)>0
 return {key,value,positive,numeric:['applied','replies','exam'].includes(key),title:s.step===0?'What are you working towards?':s.step===1?'How many hours can you invest each week?':prompts[key]?.[0],feedback:s.step===0?'Your priorities will follow this goal. You can change direction whenever you need to.':s.step===1?'That’s about '+Math.round(Number(value)*60/s.activeDays)+' minutes per active day. You choose when to use them.':prompts[key]?.[positive?1:2]}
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
