import type {OpportunityRecord} from '../opportunities-data';
import {captureAtsNoticeHtml} from './ats-eligibility-and-relevance';

// Only explicit invitations addressed to a hiring inbox. No guessed addresses,
// contact footers, accessibility, privacy, support or agency contacts.
export function hiringContact(text:string) {
  const call=/\b(?:apply (?:by|via) (?:email(?:ing)?|sending)|(?:email|send|submit|share|forward)\s+(?:us\s+)?(?:your|a)(?:\s+updated)?\s+(?:résumé|resume|cv|portfolio|application)|send an email to)\b[^.!?@\n]{0,70}?\s+((?:careers?|jobs?|hiring|recruiting|recruitment|talent|internships?|apply|joinus)(?:[.+_-][a-z0-9]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24})(?=[\s,;:)]|[.](?:\s|$)|$)/gi;
  const seen=new Set<string>();
  for(const match of text.matchAll(call)) {
    const start=match.index??0;
    const context=text.slice(Math.max(0,start-75),start+match[0].length+60);
    if(/\b(no|not|never|don't|don’t|fraud|scam|accommodations?|disability|agencies|unsolicited|privacy|avoid|beware|do not)\b/i.test(context)) continue;
    if(!/@(?:gmail|outlook|hotmail|yahoo|protonmail)\./i.test(match[1])) seen.add(match[1]);
  }
  return seen.size===1?[...seen][0]:undefined;
}

type Page={key:string;organization:string;url:string;email:string;location:string;roles:[string,string,string,string][]};
// Reviewed career pages. Each tuple is a title, live evidence, editorial summary and skills.
export const pages:Page[]=[
  {key:'snapvibr',organization:'SnapVibr',url:'https://www.snapvibr.com/careers/software-engineering-intern',
    email:'careers@snapvibr.com',location:'Worldwide · Remote',roles:[
      ['Software Engineering Intern','browser snapshot','Improve web audits and responsive interfaces. Include a project link and what you want to learn.','TypeScript,JavaScript,HTML,CSS,React,Next.js']
    ]},
  {key:'tanishqit',organization:'Tanishq IT Services',url:'https://www.tanishqitservices.com/careers',
    email:'tanishqitservices@gmail.com',location:'India · Remote',roles:[
      ['Frontend Developer Intern','responsive pages','Turn designs into React components and test accessibility across devices.','HTML,CSS,React,JavaScript,Tailwind CSS'],
      ['Software Development Intern','web applications','Develop and test web features with a team. Students and freshers can apply.','JavaScript,Python,HTML,CSS,Git'],
      ['AI Automation Intern','chatbots','Connect apps through APIs and test prompts for automation workflows.','Python,JavaScript,ChatGPT,APIs'],
      ['Marketing Intern','digital campaigns','Create social posts and measure campaign results.','Social media,Content writing,Canva,SEO']
    ]},
  {key:'gyanshu',organization:'Gyanshu Technologies',url:'https://gyanshu.tech/careers',
    email:'operations@gyanshu.tech',location:'Bhubaneswar',roles:[
      ['Python Full Stack Intern','Freshers welcome','Build Python services and web features, write SQL queries and test APIs.','Python,Django,Flask,HTML,CSS,JavaScript,SQL']
    ]},
  {key:'lemantus',organization:'Lemantus Technologies',url:'https://www.lemantus.tech/careers',
    email:'tech@lemantus.tech',location:'Noida / Remote',roles:[
      ['AI/ML Engineer','predictive systems','Internship or full-time route working on pharmaceutical supply chain prediction.','Machine learning,Automation'],
      ['UI/UX Designer','pharma-tech','Design interfaces for pharmaceutical workflows. Internship and full-time routes listed.','UI/UX']
    ]}
];

export function readPage(page:Page,html:string,now:number):OpportunityRecord[] {
  const raw=html.replace(/<a\b[^>]{0,900}?\bhref=["']mailto:([^"'?]+)[^"']*["'][^>]*>/gi,'<a> $1 ');
  const capture=captureAtsNoticeHtml(raw);
  if(!capture.complete||!capture.text) return [];
  const text=capture.text.split(/\b(?:closed positions|past openings|filled roles)\b/i)[0];
  if(!text.toLowerCase().includes(page.email)||/no (?:current )?openings|not (?:currently )?hiring|applications (?:are )?closed/i.test(text))return [];
  const rows:OpportunityRecord[]=[];
  for(const [title,evidence,summary,skills] of page.roles){
    const start=text.toLowerCase().indexOf(title.toLowerCase());
    if(start<0)continue;
    const end=Math.min(start+3500,...page.roles.map(([name])=>text.indexOf(name,start+title.length)).filter(x=>x>start));
    const section=text.slice(start,end);
    if(!section.toLowerCase().includes(evidence.toLowerCase())||!section.includes(page.email)||!/\bintern(?:ship)?\b/i.test(section)||/\b(?:closed|filled|expired|no longer accepting)\b/i.test(section))continue;
    if(page.key==='tanishqit'&&!/hiring now/i.test(text.slice(Math.max(0,start-32),start)))continue;
    rows.push({
      id:'feed-direct-'+page.key+'-'+title.toLowerCase().replace(/[^a-z0-9]+/g,'-'),organization:page.organization,title,
      category:'Internships',classification:'Internship',location:page.location,workMode:page.location.includes('Remote')?'Remote':'On-site',
      workModeUnspecified:page.key==='gyanshu',summary,requiredSkills:skills.split(','),skillsAreMandatory:false,
      compensation:'Not disclosed',compensationType:'Stipend',deadline:'Unspecified',deadlineType:'Deadline unspecified',
      availabilityStatus:'open_deadline_unspecified',eligibleStages:[],eligibleDegrees:[],eligibleBatches:[],requiredExam:'None',
      maxExperienceMonths:null,experienceRequirementStatus:'unknown',officialUrl:page.url,applicationUrl:page.url,
      hiringEmail:page.email,noticeExcerpt:section.split(page.email)[0].slice(0,2350),
      sourceType:'Official source',sourceName:page.organization,lastChecked:new Date(now).toISOString(),
      createdBy:'employer-feed',status:'published',verificationStatus:'needs_review'
    });
  }
  return rows;
}
