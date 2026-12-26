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
import {packFeed,listingForSave,unpackPage,pagePath,dueAt} from '../employer-cache';
import {boards,boardKey} from '../employer-feed';

test('feed keeps every qualifying opening and counts rejection and duplicate outcomes',()=>{
  const counts={raw:0,rejected:0,duplicates:0};
  const jobs=Array.from({length:92},(_,id)=>({...j,id:id+1}));
  expect(readBoard(b,{jobs:[...jobs,j,{...j,title:'Senior Developer'}]},now,counts)).toHaveLength(92);
  expect(counts).toEqual({raw:94,rejected:1,duplicates:1});
  expect(new Set(boards.map(boardKey)).size).toBe(boards.length);
});

test('trainee without a year range is reviewable but ambiguous and senior openings stay out',()=>{
  const content='Build and test embedded software for our engineering team in the automotive industry.';
  expect(toOpening(b,{...j,title:'Software Trainee',content},now)?.verificationStatus).toBe('needs_review');
  expect(toOpening(b,{...j,title:'Software Engineer',content},now)).toBeNull();
  expect(toOpening(b,{...j,title:'Software Trainee',content:content+' Minimum 3 years of experience required.'},now)).toBeNull();
});

test('tracker reads just one page and rejects missing or stale openings',async()=>{
  const o=toOpening(b,j,now)!;
  const rows=Array.from({length:1800},(_,i)=>({...o,id:'feed-id-'+i,noticeExcerpt:'e'.repeat(1500)}));
  const chunks=packFeed({example:{checked:now,rows}});
  const index={generation:'test',ends:chunks.map(c=>c.last),sources:{}};
  expect(chunks.length).toBeGreaterThan(1);
  const map=new Map(chunks.map((c,i)=>[pagePath(index,i),c.payload]));
  expect(chunks.flatMap(c=>unpackPage(c.payload).example.rows)).toHaveLength(rows.length);
  let reads=0;
  const read=async(path:string)=>{reads++;return map.get(path)};
  for(const id of index.ends) expect((await listingForSave({index},id,now,read))?.id).toBe(id);
  expect(reads).toBe(chunks.length);
  expect(await listingForSave({index},rows[0].id,now+48*3600000,read)).toBeUndefined();
  expect(await listingForSave({index},'feed-id-00000',now,read)).toBeUndefined();
  expect(await listingForSave({payload:gzipSync(JSON.stringify({example:{checked:now,rows:[o]}})).toString('base64')},o.id,now,read)).toEqual(JSON.parse(JSON.stringify(o)));
});

test('new boards are first, healthy boards rotate and failing boards back off',()=>{
  const state={checked:now,attempted:now,failures:0};
  expect(dueAt()).toBe(0);
  expect(dueAt(state)).toBe(now+6*3600000);
  expect(dueAt({...state,failures:1})).toBe(now+3600000);
  expect(dueAt({...state,failures:10})).toBe(now+12*3600000);
});
