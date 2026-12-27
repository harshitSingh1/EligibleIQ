import Link from 'next/link';
import {ArrowUpRight, Compass, Code2, Layers, Medal, Users, FileText, Send, CalendarCheck, MessagesSquare, Flag} from 'lucide-react';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import DailyPlan from './DailyPlan';
import s from './guide.module.css';

export const metadata={title:'How to get a job in 2027 | EligibleIQ',description:'Wondering what to put on your résumé or why nobody’s replying? Start with the question that’s bothering you today.'};

const steps=[
  {icon:Compass,title:'I’m in fifth semester. What can I apply for?',action:'Finding your first role',body:'If you’re still deciding between two careers, I’d give each one an afternoon. Say you helped run your college fest. Did you enjoy figuring out why registrations dropped, or fixing the form that kept crashing? That’s a useful clue.',example:'Add your semester and graduation year to Passport. Save three openings that fit your batch and read the “What you’ll do” section. Which task would you actually like to try this weekend?',links:[['Dashboard','/?tab=dashboard'],['Passport','/?tab=passport'],['Career Paths','/career-pathways']]},
  {icon:Layers,title:'My résumé looks empty. What goes on it?',action:'Your first project',body:'Go back to that fest. Someone probably spent the night before it checking a spreadsheet for duplicate entries. If you could save them even part of that evening, you’d have a project worth talking about.',example:'Make a small sheet of fictional entries. Try two students with the same name. Does your script accidentally remove one? Fix it, then show the failing example and the fix in your README. If you need a brief to work from, try Forage and label the work as a simulation.',links:[['Portfolio guide','/community/portfolio'],['Forage','https://www.theforage.com/'],['Opportunities','/programs']]},
  {icon:Code2,title:'Why do I go blank when I try it alone?',action:'Interview practice',body:'Ever watched someone solve a problem, thought “that makes sense”, and gone blank when you tried it alone? Tomorrow, before you open a new question, try yesterday’s one on paper. Write down the exact line where you get stuck.',example:'For coding roles, pick one place to start. Try Coding Ninjas for a walkthrough, CodeChef for topic practice or HackerRank for exercises. Build up to 3–4 problems if you have time. In a LeetCode or Codeforces contest, play by the rules. Even zero solves gives you a question to revisit. For analyst roles, try explaining a surprising number in a spreadsheet.',links:[['Coding Ninjas','https://www.naukri.com/code360/interview-bundle/coding-ninjas'],['CodeChef','https://www.codechef.com/practice'],['HackerRank','https://www.hackerrank.com/domains/algorithms'],['LeetCode','https://leetcode.com/contest/'],['Codeforces','https://codeforces.com/contests']]},
  {icon:Medal,title:'Is this certificate worth my money?',action:'Before you pay',body:'It’s tempting to buy a course when a friend adds another badge to LinkedIn. I’d put the payment on hold for a day. Open five jobs you’d genuinely take. What would the course help you do in those jobs?',example:'If you want cloud support work, try an AWS or Azure lab first. Can you explain what broke and how you fixed it? Look at ServiceNow CSA for platform administration, or ISC2 CC and CEH for security. Check the syllabus, prerequisites and full cost before you commit.',links:[['AWS','https://aws.amazon.com/certification/certified-cloud-practitioner/'],['Azure','https://learn.microsoft.com/en-us/certifications/exams/az-900/'],['ServiceNow CSA','https://learning.servicenow.com/lxp/en/pages/now-learning-get-certified?achievement_id=208e1d77dbc27f40de3cdb85ca961987&id=amap_detail'],['ISC2 CC','https://www.isc2.org/Certifications/CC'],['CEH','https://www.eccouncil.org/train-certify/certified-ethical-hacker-ceh-/']]},
  {icon:Users,title:'Can I join a hackathon if I’m still learning?',action:'Meeting people',body:'Yes. When you’re looking for teammates, offer to own one small part. “I can build the registration screen and test it on my phone” gives a team a much clearer idea of how you’ll help than “Anyone need a beginner?”',example:'If you can get to a nearby campus, stay for the conversations after judging. Ask a mentor, “Where would this break if your team used it tomorrow?” If they’re happy to hear from you, send the fix. An online event works too if travel eats into your budget.',links:[['Find hackathons','/programs?hub=hackathons'],['Execution guide','/community/hackathons'],['Devfolio','https://devfolio.co/hackathons/open']]},
  {icon:FileText,title:'I match about 70%. Should I apply?',action:'Reading the fine print',body:'Which 30% is missing? If it’s “Docker preferred”, I’d apply. If it’s “2027 graduates only” and you graduate in 2028, I’d spend that time elsewhere. If the wording is vague, ask before you rule yourself out.',example:'In Smart Apply, open Prepare Application → Resume. For a data role, lead with the duplicate check you built. “Flagged duplicate entries for review instead of deleting registrations with matching names” works if that’s what happened. Five applications is a useful daily target when you find five good fits.',links:[['Smart Apply','/smart-apply'],['Résumé guide','/community/resume'],['Harvard résumé advice','https://careerservices.fas.harvard.edu/ai-resumes-and-cover-letters/']]},
  {icon:Send,title:'How do I ask a stranger for a referral?',action:'The first message',body:'You can write to a senior from your college even if you’ve never met. Tell them how you found them, which opening you mean and why you think you could do the work. Check whether the company needs a referral before you apply.',example:'“Hi Aditi, I’m a junior from your college. I saw the data intern opening on your team [job ID]. I built a tool to catch duplicate fest registrations [demo link]. Would you be open to taking a look and referring me if you think it’s a fit? I understand if you’re busy.”',links:[['LinkedIn','https://www.linkedin.com/'],['Outreach templates','/community/cold-email'],['Networking tips','https://careercenter.umich.edu/content/networking-resources']]},
  {icon:CalendarCheck,title:'I applied. How long do I wait?',action:'Following up',body:'That little urge to refresh your inbox after every lecture is real. Give yourself a date to check back. Save the link, job ID and date in Tracker. If you have a contact and they gave no timeline, one reply in the same thread after 3–4 days is enough.',example:'“Hi Aditi, I applied for the data internship [job ID] on Monday. Is there anything else I can share that would help the team review my application? Thanks for your time.” If they gave a date, wait until it passes. If they ask for no follow-ups, leave it there.',links:[['Tracker','/?tab=tracker'],['Calendar','/opportunity-calendar'],['Follow-up templates','/smart-apply']]},
  {icon:MessagesSquare,title:'Everyone seems to be getting placed except me.',action:'When it’s been a tough week',body:'It hurts to congratulate a friend and then open another rejection email. You can be happy for them and still wish it had been your turn. Give yourself the evening off. When you’re ready, look at where your last few applications stopped.',example:'No calls yet? Hand a friend your résumé and the job post. Give them ten seconds, then ask which project they’d ask you about. Getting interviews? Write down the question that threw you and talk through it with that friend. Pick just one thing to try differently next week.',links:[['Review applications','/?tab=tracker'],['Community','/community']]}
];

export default function JobGuide(){
  return <><main className={s.page}>
    <Link href="/?tab=dashboard" className={s.back}>← Dashboard</Link>
    <header className={s.hero}>
      <div><small>FIRST JOB GUIDE  /  2027</small><h1>How to get a job <em>in 2027</em></h1>
        <p>Maybe you’re between lectures, scrolling through internships. Maybe you graduated months ago and your inbox is still quiet. What’s on your mind today?</p>
        <a href="#plan">Pick one thing for today <ArrowUpRight size={17}/></a>
      </div>
      <div className={s.orbit} aria-hidden="true"><span><Flag size={54}/></span><b>01</b><b>09</b></div>
    </header>
    <nav className={s.questions} aria-label="Jump to a question">
      <a href="#step-1">Where do I start?</a>
      <a href="#step-2">I have no experience</a>
      <a href="#step-6">Do I qualify?</a>
      <a href="#step-7">I need a referral</a>
      <a href="#step-9">I’m getting no replies</a>
    </nav>
    <div className={s.layout}>
      <DailyPlan/>
      <section className={s.path} aria-label="Questions about finding your first job">
        {steps.map(({title,icon:Icon,action,body,example,links},i)=>
          <article key={title} id={'step-'+(i+1)}>
            <span className={s.pin}><Icon size={21}/></span>
            <small>0{i+1} · {action}</small>
            <h2>{title}</h2><p>{body}</p>
            <aside>{example}</aside>
            <div className={s.links}>{links.map(([label,url])=>url.startsWith('/')?
              <Link key={url} href={url}>{label} <ArrowUpRight size={14}/></Link>:
              <a key={url} href={url} target="_blank" rel="noopener noreferrer">{label} <ArrowUpRight size={14}/></a>)}</div>
          </article>)}
      </section>
    </div>
  </main><PublicSiteFooter/></>;
}
