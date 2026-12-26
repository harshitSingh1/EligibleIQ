import Link from 'next/link';
import {ArrowUpRight, Compass, Code2, Layers, Medal, Users, FileText, Send, CalendarCheck, MessagesSquare, Flag} from 'lucide-react';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import DailyPlan from './DailyPlan';
import s from './guide.module.css';

export const metadata={title:'How to get a job in 2027 | EligibleIQ',description:'A practical first-job plan for students and recent graduates, from building proof of skills to following up.'};

const steps=[
  {icon:Compass,title:'Choose a role to try',action:'Save three real openings',body:'Unsure where to begin? Compare one internship, one trainee role and one graduate job. Circle the skills that appear twice. Pick one to practise this week. Set your current semester and graduation year in Passport before filtering.',example:'Three analyst roles mention SQL. Build a small report showing which campus events attract repeat visitors.',links:[['Dashboard','/?tab=dashboard'],['Passport','/?tab=passport'],['Career Paths','/career-pathways']]},
  {icon:Layers,title:'Build something you can explain',action:'Publish one small project',body:'Start with a problem you know. Show the first version to a classmate, fix one issue and record what changed. Put a demo, setup steps and a real result at the top of your README.',example:'No work experience yet? Try a Forage job simulation. List it as a simulation and explain your task. Never present it as employment or share confidential materials.',links:[['Portfolio guide','/community/portfolio'],['Forage','https://www.theforage.com/'],['Opportunities','/programs']]},
  {icon:Code2,title:'Practise for the actual interview',action:'Solve one problem without help',body:'For software roles, start with arrays and strings. Use Coding Ninjas for concepts, CodeChef for topic practice and HackerRank for skill badges. Work toward 3–4 problems a day. Revisit a mistake before starting a new topic.',example:'Ready for more? Try a weekly LeetCode contest or a Codeforces round. Zero or one honest solve is fine. Follow contest rules to avoid penalties or a ban. Afterwards, read the editorial and solve it again from scratch. For other roles, practise a case, spreadsheet or design task instead.',links:[['Coding Ninjas','https://www.naukri.com/code360/interview-bundle/coding-ninjas'],['CodeChef','https://www.codechef.com/practice'],['HackerRank','https://www.hackerrank.com/domains/algorithms'],['LeetCode','https://leetcode.com/contest/'],['Codeforces','https://codeforces.com/contests']]},
  {icon:Medal,title:'Choose a certificate with a purpose',action:'Check five job descriptions first',body:'Look for a credential employers in your chosen field actually mention. Try a lab before paying for an exam. Check the fees and prerequisites on the official page.',example:'Cloud → AWS Cloud Practitioner or Azure Fundamentals. Platform administration → ServiceNow CSA. Security → ISC2 CC for foundations, or CEH if ethical hacking is your target. Pair the credential with a working demo.',links:[['AWS','https://aws.amazon.com/certification/certified-cloud-practitioner/'],['Azure','https://learn.microsoft.com/en-us/certifications/exams/az-900/'],['ServiceNow CSA','https://learning.servicenow.com/lxp/en/pages/now-learning-get-certified?achievement_id=208e1d77dbc27f40de3cdb85ca961987&id=amap_detail'],['ISC2 CC','https://www.isc2.org/Certifications/CC'],['CEH','https://www.eccouncil.org/train-certify/certified-ethical-hacker-ceh-/']]},
  {icon:Users,title:'Meet people through hackathons',action:'Enter one event this month',body:'Check your college and nearby campuses. Prefer an in-person event when travel is affordable. You can demonstrate your work to mentors, judges and sponsors and ask about internships. Online events are useful too.',example:'Before leaving, ask “What would make this demo useful to your team?” Send the improved version to anyone who invited a follow-up. Even without a prize, you have a project story.',links:[['Find hackathons','/programs?hub=hackathons'],['Execution guide','/community/hackathons'],['Devfolio','https://devfolio.co/hackathons/open']]},
  {icon:FileText,title:'Apply before you feel perfect',action:'Aim for five thoughtful applications a day',body:'Treat a 70% skill match as a reason to look closer. Check mandatory degree, location, experience and batch requirements first. Missing a preferred tool need not stop you. Apply to fewer roles if there are fewer genuine fits.',example:'In Smart Apply, open Prepare Application → Resume. Compare the requirements with your master résumé, move the most relevant project up and rewrite one bullet with evidence. Review every claim before sending.',links:[['Smart Apply','/smart-apply'],['Résumé guide','/community/resume'],['Harvard résumé advice','https://careerservices.fas.harvard.edu/ai-resumes-and-cover-letters/']]},
  {icon:Send,title:'Ask for a useful introduction',action:'Write to one relevant person',body:'Look for an alumnus or a recruiter who works with that team. Check whether a referral must come before applying. If you already applied, include the job ID and ask whether a referral is still possible. Give them room to decline.',example:'Hi [name], I saw your work on [topic]. I applied for [role, job ID] at [company]. My [project link] shows how I handled [relevant task]. If referrals are still open, would you feel comfortable referring me? Thanks for considering it.',links:[['LinkedIn','https://www.linkedin.com/'],['Outreach templates','/community/cold-email'],['Networking tips','https://careercenter.umich.edu/content/networking-resources']]},
  {icon:CalendarCheck,title:'Follow up once, then keep moving',action:'Set a reminder for day four',body:'Save the job ID, link and application date in Tracker. If the employer gave no timeline, consider a short follow-up after 3–4 days. Respect any longer timeline or no-contact request. Reply in the same email thread.',example:'Hi [name], I’m following up on my [role, job ID] application from [date]. I’m still interested in [specific team goal]. Is there anything else I can provide? Thank you for your time.',links:[['Tracker','/?tab=tracker'],['Calendar','/opportunity-calendar'],['Follow-up templates','/smart-apply']]},
  {icon:MessagesSquare,title:'Learn from each round',action:'Review your week every Sunday',body:'No replies? Recheck the roles you chose and the first half of your résumé. Getting interviews but missing the next round? Practise the questions that slowed you down. Change one thing at a time.',example:'Prepare three short stories about a mistake, a decision and working with others. For each, describe the situation, your task, what you did and the result. Ask a friend to challenge one detail.',links:[['Review applications','/?tab=tracker'],['Community','/community']]}
];

export default function JobGuide(){
  return <><main className={s.page}>
    <Link href="/?tab=dashboard" className={s.back}>← Dashboard</Link>
    <header className={s.hero}>
      <div><small>FIRST JOB GUIDE  /  2027</small><h1>How to get a job <em>in 2027</em></h1>
        <p>Pick a role, show what you can do and make each application count.</p>
        <a href="#plan">Start today’s plan <ArrowUpRight size={17}/></a>
      </div>
      <div className={s.orbit} aria-hidden="true"><span><Flag size={54}/></span><b>01</b><b>09</b></div>
    </header>
    <div className={s.layout}>
      <DailyPlan/>
      <section className={s.path} aria-label="Nine steps to your first job">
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
