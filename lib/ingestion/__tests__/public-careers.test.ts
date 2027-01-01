import {test,expect} from 'bun:test';
import {internships,renderRows} from '../public-careers';
import {mergeEmployerFeed} from '@/components/EmployerFeed';
import {boards,toOpening} from '../employer-feed';
const now=Date.parse('2026-12-30T04:00:00Z');
const role='<h3>AI Engineer Intern</h3><p>Build models with Python and test them.</p>';
const form='<h2>Apply Now</h2><button>Submit Application</button>';
test('one application form can host multiple independently removed internships',()=>{
  expect(internships(role+role.replace('AI','Data')+form,now)).toHaveLength(2);
  expect(internships(role+form,now)).toHaveLength(1);
  expect(internships(role,now)).toEqual([]);
  expect(internships(role+' Apply by 2026-12-28'+form,now)).toEqual([]);
  expect(internships(role+' Applications are closed '+form,now)).toEqual([]);
  expect(boards.map(b=>b.slug)).toEqual(expect.arrayContaining(['cclfg','verto']));
});
test('only current, matching employer job URLs with open deadlines survive',()=>{
  const item={title:'Software Engineering Intern',id:'123',url:'https://apply.careers.microsoft.com/careers/job/123',location:'Bengaluru, India',
    description:'Software engineering internship. Currently enrolled in a bachelor degree in engineering. Build accessible web tools for customers.',deadline:''};
  const rows=(changes:Partial<typeof item>,checked=now)=>renderRows('microsoft',{checked,sources:{microsoft:[{...item,...changes}],accenture:[],seagate:[],tata:[]}},now);
  expect(rows({})).toHaveLength(1);
  expect(rows({deadline:'2026-12-29'})).toEqual([]);
  expect(rows({description:item.description+' This position is closed.'})).toEqual([]);
  expect(rows({url:'https://apply.careers.microsoft.com/careers'})).toEqual([]);
  expect(rows({id:'456'})).toEqual([]);
  expect(rows({},now-86400000)).toEqual([]);
});

test('separate CC&L requisitions keep their individual application links',()=>{
  const b=boards.find(x=>x.slug==='cclfg')!;
  const postings=['Engineering Intern','Data Intern'].map((title,id)=>toOpening(b,{id:id+10,title,location:{name:'Gurugram, India'},content:'Software engineering internship. Currently enrolled in a bachelor degree in engineering. Build accessible web tools for customers.'},now)!);
  expect(postings[0].officialUrl).toContain('?gh_jid=10');
  expect(mergeEmployerFeed([],postings,now)).toHaveLength(2);
});

test('shared career pages only accept active matching roles, including remove and expiry',()=>{
  const item={title:'Software Developer Intern',id:'software-developer-intern',url:'https://eulogik.com/careers',location:'Bhopal, India',
    description:'Internship. Develop new web applications with JavaScript, React and Python and contribute to active projects.',deadline:''};
  const rows=(items:typeof item[])=>renderRows('eulogik',{checked:now,sources:{eulogik:items}},now);
  expect(rows([item])).toHaveLength(1);
  expect(rows([])).toEqual([]);
  expect(rows([{...item,description:item.description+' Apply before 2026-11-30'}])).toEqual([]);
  expect(rows([{...item,url:'https://eulogik.com/'}])).toEqual([]);
  expect(rows([{...item,description:item.description+' Applications are closed.'}])).toEqual([]);
});

test('DP World closes at its exact Apply Before time',()=>{
  const rows=(time:string)=>renderRows('dpworld',{checked:now,sources:{dpworld:[{title:'Software Engineering Intern',id:'42',
    url:'https://ehpv.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/42',location:'Mumbai, India',
    description:'Build and maintain software engineering projects with Python during this internship. Apply Before 12/30/2026, '+time,deadline:''}]}},now);
  expect(rows('03:59 AM')).toEqual([]);
  expect(rows('04:01 AM')[0].deadlineExactAt).toBe('2026-12-30T04:01:00.000Z');
});

test('Codework binds each role to its own live posting and excludes senior and expired listings',()=>{
  const item={title:'Android Developer',id:'14',url:'https://interview.codeworktechnology.com/jobs/14',location:'Remote',
    description:'Experience: 0-3 years\nEducation: Bachelors or Masters\nBuild native Android applications using Kotlin and Java, test and maintain existing apps.',salary:'10k-25k',deadline:''};
  const rows=(patch:Partial<typeof item>)=>renderRows('codework',{checked:now,sources:{codework:[{...item,...patch}]}},now);
  expect(rows({})[0]?.compensation).toContain('10k-25k');
  expect(rows({id:'9'})).toEqual([]);
  expect(rows({deadline:'2026-12-29'})).toEqual([]);
  expect(rows({description:item.description+' Experience: 5–8+ years'})).toEqual([]);
  expect(rows({description:item.description+' Applications are closed.'})).toEqual([]);
  expect(renderRows('codework',{checked:now,sources:{codework:[]}},now)).toEqual([]);
});

test('CIS keeps a posting through its last day and rejects removed, closed or experienced roles',()=>{
  const item={id:'qa-internship-jobs',url:'https://career.cisin.com/job/qa-internship-jobs',
    title:'AI-Augmented QA & Test Automation Intern (Campus Drive)',location:'Indore, India',
    description:'Experience: 0-1 years\nWork on test automation and build software quality checks for web apps during this internship.',deadline:'2027-12-18'};
  const rows=(patch:Partial<typeof item>,time='2027-12-18T06:00:00Z')=>{
    const checked=Date.parse(time);
    return renderRows('cisin',{checked,sources:{cisin:[{...item,...patch}]}},checked);
  };
  expect(rows({})[0]?.deadline).toBe(item.deadline);
  expect(rows({},'2027-12-19T01:00:00Z')).toEqual([]);
  expect(rows({deadline:''})).toEqual([]);
  expect(rows({description:item.description.replace('0-1','3-5')})).toEqual([]);
  expect(rows({description:item.description+' Applications are closed.'})).toEqual([]);
  expect(rows({url:'https://career.cisin.com/'})).toEqual([]);
  expect(renderRows('cisin',{checked:now,sources:{cisin:[]}},now)).toEqual([]);
});

test('Kraya keeps distinct query IDs and removes closed, expired and experienced jobs',()=>{
  const item={title:'Frontend Developer Intern',id:'frontend-intern-001',url:'https://www.kraya.io/careers/jobs?job=frontend-intern-001',
    location:'Nagpur, India',description:'6 Months\nExperience: 0 years\nBuild and test frontend applications with React, Tailwind and TypeScript during this internship.',deadline:''};
  const rows=(patch:Partial<typeof item>)=>renderRows('kraya',{checked:now,sources:{kraya:[{...item,...patch}]}},now);
  expect(rows({})[0]?.officialUrl).toBe(item.url);
  expect(rows({})[0]?.deadline).toBe('Unspecified');
  expect(rows({id:'other'})).toEqual([]);
  expect(rows({url:'https://www.kraya.io/careers/jobs'})).toEqual([]);
  expect(rows({deadline:'2026-12-29'})).toEqual([]);
  expect(rows({description:item.description+' Applications are closed.'})).toEqual([]);
  expect(rows({title:'Backend Developer',description:'Experience: 3+ years of experience developing backend services and building APIs for web platforms.'})).toEqual([]);
  expect(renderRows('kraya',{checked:now,sources:{kraya:[]}},now)).toEqual([]);
});

test('Kraya reviewed roles retain unknown experience and stop matching when requirements change',()=>{
  const item={id:'job-002',title:'Vendor Onboarding Associate',url:'https://www.kraya.io/careers/jobs?job=job-002',
    location:'Nagpur, India',description:'Support vendors with product uploads, verification and account onboarding. Bachelor’s degree or equivalent experience.',deadline:''};
  const rows=(extra:string)=>renderRows('kraya',{checked:now,sources:{kraya:[{...item,description:item.description+extra}]}},now);
  expect(rows('')[0]?.experienceRequirementStatus).toBe('unknown');
  expect(rows(' Experience: 4+ years required.')).toEqual([]);
});
