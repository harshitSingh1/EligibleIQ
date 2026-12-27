import {expect,test} from 'bun:test';
import {EMPTY_STUDENT_PROFILE,INITIAL_OPPORTUNITIES} from '../opportunities-data';
import {shortlist} from '../student-matches';

const job={...INITIAL_OPPORTUNITIES[0],isDemoData:false,officialUrl:'https://example.org/job'};
const student={...EMPTY_STUDENT_PROFILE,degree:'B.Tech / B.E.',academicStage:'Third Year' as const,skills:['SQL'],graduationYear:2027};
const now=Date.parse('2026-10-01');
test('exclude duplicates, closed, demo and unsafe links',()=>{
  const matches=shortlist([job,job,{...job,id:'closed',deadline:'2025-01-01'},{...job,id:'demo',isDemoData:true},{...job,id:'invalid',officialUrl:'javascript:alert(1)'}],student,now);
  expect(matches.map(x=>x.o.id)).toEqual([job.id]);
  expect(matches[0].hits).toContain('SQL');
});
test('a shared skill does not override an explicit batch conflict',()=>{
  expect(shortlist([job],{...student,graduationYear:2024},now)).toHaveLength(0);
});
