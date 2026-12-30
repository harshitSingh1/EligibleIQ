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
