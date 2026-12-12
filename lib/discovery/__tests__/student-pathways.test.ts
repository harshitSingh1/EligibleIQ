import {describe,test,expect} from 'bun:test';
import {pathwayOptions,examMatches,verifiedExplorerRecords} from '../student-pathways';
import type {OpportunityRecord} from '@/lib/opportunities-data';
describe('student pathways',()=>{
 test('all eleven hubs are available without invented counts',()=>{
  const options=pathwayOptions('all',[],'BCA');
  expect(options.length).toBe(11);
  expect(options.every(o=>o.count===0)).toBe(true);
  expect(pathwayOptions('work',[],'').length).toBe(4);
 });
 test('exam names never imply another qualification',()=>{
  const record={requiredExam:'TCS iON NQT'} as OpportunityRecord;
  expect(examMatches(record,['TCS NQT'])).toBe(false);
  expect(examMatches(record,['tcs ion nqt'])).toBe(true);
  expect(examMatches({...record,requiredExam:'None'},['None'])).toBe(false);
 });
 test('drafts and demo records are never live',()=>{
  expect(verifiedExplorerRecords([{status:'draft'},{status:'published',isDemoData:true}] as OpportunityRecord[])).toEqual([]);
 });
});
