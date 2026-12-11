import { describe, expect, test } from 'bun:test';
import { matchesCareerHub, matchesHubDegree, selectCareerHubOpenings } from '../career-hubs';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const record: OpportunityRecord = {
  id: 'hub-test-record', title: 'Graduate Software Engineer', organization: 'Test organization',
  category: 'Jobs', classification: 'Engineering', summary: 'Test-only record',
  location: 'India', workMode: 'On-site', compensation: 'Not specified', compensationType: 'Salary',
  deadline: '2026-12-28', deadlineType: 'Officially announced', eligibleStages: ['Recent Graduate'],
  eligibleDegrees: ['B.Tech'], eligibleBatches: [], maxExperienceMonths: 24, minExperienceMonths: 0,
  requiredSkills: [], requiredExam: 'None', officialUrl: 'https://example.org/careers',
  sourceType: 'Official source', sourceName: 'Test source', lastChecked: '2026-12-11',
  lastVerifiedAt: '2026-12-11T00:00:00Z', verificationStatus: 'officially_verified',
  status: 'published', createdBy: '', lifecycleState: 'published',
};
describe('career hubs', () => {
  test('freshers require relevant stage and no explicit minimum experience', () => {
    expect(matchesCareerHub(record,'freshers')).toBe(true);
    expect(matchesCareerHub({...record,minExperienceMonths:12},'freshers')).toBe(false);
    expect(matchesCareerHub({...record,eligibleStages:[]},'freshers')).toBe(false);
  });
  test('exam pathway requires explicit exam criterion', () => {
    expect(matchesCareerHub(record,'exam-to-career')).toBe(false);
    expect(matchesCareerHub({...record,requiredExam:'TCS NQT'},'exam-to-career')).toBe(true);
    expect(matchesCareerHub({...record,requiredExam:'Unknown'},'exam-to-career')).toBe(false);
  });
  test('government technology excludes unrelated government roles', () => {
    expect(matchesCareerHub({...record,category:'Government',title:'Scientist B'},'government-tech')).toBe(true);
    expect(matchesCareerHub({...record,category:'Government',title:'Clerk',classification:'Administration'},'government-tech')).toBe(false);
  });
  test('degree filters never infer unspecified degrees', () => {
    expect(matchesHubDegree(record,'B.Tech / B.E.')).toBe(true);
    expect(matchesHubDegree(record,'BCA')).toBe(false);
    expect(matchesHubDegree({...record,eligibleDegrees:[]},'B.Tech / B.E.')).toBe(false);
  });
  test('exclude demo, unverified, unsafe and expired records', () => {
    const now = new Date('2026-12-11T12:00:00Z');
    expect(selectCareerHubOpenings([{...record,isDemoData:true},{...record,verificationStatus:'needs_review'},{...record,officialUrl:'javascript:alert(1)'},{...record,deadline:'2026-12-10'}],'freshers',now)).toEqual([]);
  });
});
