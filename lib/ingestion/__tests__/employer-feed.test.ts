import {expect,test} from 'bun:test';
import {readBoard,toOpening,type Board} from '../employer-feed';
import {mergeEmployerFeed} from '@/components/EmployerFeed';
const b:Board={provider:'greenhouse',slug:'example',employer:'Example'};
const now=Date.parse('2026-12-24T12:00:00Z');
const j={id:81,title:'Engineering Intern',location:{name:'Bengaluru, India'},content:'<p>Software engineering internship. Currently enrolled in a bachelor degree in engineering. Build accessible web tools for customers.</p>'};

test('India student posts and closure replacement',()=>{
  const rows=readBoard(b,{jobs:[j,j]},now);
  expect(rows).toHaveLength(1);
  expect(rows[0].verificationStatus).toBe('needs_review');
  expect(rows[0].deadline).toBe('Unspecified');
  expect(readBoard(b,{jobs:[]},now)).toHaveLength(0);
  expect(()=>readBoard(b,{error:'offline'},now)).toThrow();
  expect(mergeEmployerFeed([{...rows[0],id:'canonical'}],rows,now)).toHaveLength(1);
  expect(mergeEmployerFeed([],rows,now+48*3600000)).toHaveLength(0);
  expect(mergeEmployerFeed([],[{...rows[0],deadline:'2026-12-23'}],now)).toHaveLength(0);
});
test('reject experienced roles, ambiguous jobs, foreign locations and expired windows',()=>{
  for(const patch of [{title:'Senior Engineer'},{content:'Minimum 3 years of experience in software development is required for this role.'},
    {title:'Accountant',content:'Build products for the technology sector and work on software delivery.'},
    {location:{name:'Boston, United States'}},{applicationDeadline:'2026-12-24T17:30:00+05:30'}]) {
    expect(toOpening(b,{...j,...patch},now)).toBeNull();
  }
});
test('validate Ashby and Lever destinations and posting visibility',()=>{
  const ash={...b,provider:'ashby' as const};
  const raw={id:'123',title:j.title,location:'Pune, India',descriptionPlain:j.content,jobUrl:'https://jobs.ashbyhq.com/example/123'};
  expect(toOpening(ash,raw,now)?.category).toBe('Internships');
  expect(toOpening(ash,{...raw,isListed:false},now)).toBeNull();
  const lever={...b,provider:'lever' as const};
  const post={id:'abc',text:j.title,categories:{location:'Mumbai, India'},description:j.content,hostedUrl:'https://jobs.lever.co/example/abc'};
  expect(toOpening(lever,post,now)?.organization).toBe('Example');
  expect(toOpening(lever,{...post,hostedUrl:'https://untrusted.example/abc'},now)).toBeNull();
});
import { gzipSync } from 'node:zlib';
import {currentFeedRows,decodeFeed} from '../employer-cache';
test('student saves can only resolve current feed snapshots',()=>{
  const o=toOpening(b,j,now)!;
  const data=gzipSync(JSON.stringify({example:{checked:now,rows:[o,{...o,id:'old',deadline:'2026-12-01'}]}})).toString('base64');
  expect(currentFeedRows(decodeFeed(data),now).map(x=>x.id)).toEqual([o.id]);
  expect(currentFeedRows(decodeFeed(data),now+48*3600000)).toEqual([]);
  expect(currentFeedRows(decodeFeed(undefined),now)).toEqual([]);
  expect(toOpening(b,{...j,title:'Engineering Intern - 3+ years'},now)).toBeNull();
});