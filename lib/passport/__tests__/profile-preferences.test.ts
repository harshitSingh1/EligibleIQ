import {expect,test} from 'bun:test';
import {ageAt,fitsAudience} from '../profile-preferences';
import {parseStrictExamQualifications,sanitizeExamQualifications} from '../exam-passport';
import type {OpportunityRecord} from '../../opportunities-data';

test('DOB follows birthdays and rejects invalid dates',()=>{
  expect(ageAt('2002-05-10','2026-05-09')).toBe(23);
  expect(ageAt('2002-05-10','2026-05-10')).toBe(24);
  expect(ageAt('2002-02-29')).toBeUndefined();
});
test('only explicit restrictions filter discovery',()=>{
  const job=(title:string)=>({title,summary:''} as OpportunityRecord);
  expect(fitsAudience(job('Women only'),'Male')).toBe(false);
  expect(fitsAudience(job('Only male candidates'),'Female / Women-in-STEM eligible')).toBe(false);
  for(const title of ['Women preferred','Open to women and men','Not only women','Software Engineer']){
    expect(fitsAudience(job(title),'Male')).toBe(true);
  }
  expect(fitsAudience(job('Women only'),'Prefer not to say')).toBe(true);
});
test('scorecard month survives both persistence paths',()=>{
  const records=[{exam:'GATE',score:'735 / 1000',month:'03',year:'2025',validity:'36 months'}];
  expect(sanitizeExamQualifications(parseStrictExamQualifications(records,m=>{throw Error(m)}))).toEqual(records);
});
