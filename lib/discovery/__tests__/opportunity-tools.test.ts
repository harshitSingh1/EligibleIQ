import {describe,test,expect} from 'bun:test';
import {publicCalendarEvents,collectionRecords,comparisonRows} from '../opportunity-tools';
import type {OpportunityRecord} from '@/lib/opportunities-data';
const now=new Date('2026-12-12T08:00:00Z');
const record:OpportunityRecord={id:'tools-test',title:'Government Software Engineer',organization:'Test institution',category:'Government',classification:'Software',summary:'Test fixture only',location:'India',workMode:'On-site',compensation:'Not specified',compensationType:'Salary',deadline:'2026-12-30',deadlineType:'Officially announced',eligibleStages:['Recent Graduate'],eligibleDegrees:['B.Tech'],eligibleBatches:[2026],maxExperienceMonths:12,requiredSkills:[],requiredExam:'None',officialUrl:'https://example.org/notice',sourceType:'Official source',sourceName:'Test notice',lastChecked:'2026-12-12',lastVerifiedAt:'2026-12-12T00:00:00Z',verificationStatus:'officially_verified',status:'published',createdBy:''};
describe('public opportunity tools',()=>{
 test('only official dated events appear; no inferred exam date',()=>{
  expect(publicCalendarEvents([record],now).map(e=>e.kind)).toEqual(['deadline']);
  expect(publicCalendarEvents([{...record,deadlineType:'Historically estimated'}],now)).toEqual([]);
  expect(publicCalendarEvents([{...record,isDemoData:true}],now)).toEqual([]);
  expect(publicCalendarEvents([{...record,assessmentDate:'2026-12-29'}],now).some(e=>e.kind==='assessment')).toBe(true);
 });
 test('collections require explicit matching evidence',()=>{
  expect(collectionRecords([record],'gov-it',now).length).toBe(1);
  expect(collectionRecords([record],'first-year',now)).toEqual([]);
  expect(collectionRecords([{...record,isDemoData:true}],'gov-it',now)).toEqual([]);
 });
 test('comparison does not infer fees or documents',()=>{
  expect(comparisonRows([record]).find(row=>row[0]==='Application fee')).toEqual(['Application fee','Not specified']);
  expect(comparisonRows([{...record,applicationFee:'INR 500'}]).find(row=>row[0]==='Application fee')).toEqual(['Application fee','INR 500']);
 });
});
