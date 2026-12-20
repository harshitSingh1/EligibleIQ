import {describe,it,expect} from 'bun:test';
import {partitionStudentPatch,normalizeOwnedApplication} from '@/lib/backend/services/student-persistence';
import {parseOpportunitySubmission} from '@/lib/backend/services/organization-persistence';
import {authTokenDigest} from '@/lib/auth/durable-auth-store';
describe('01B.04 persistence boundaries',()=>{
 it('accepts only explicitly provided profile fields, not identity, role or fabricated defaults',()=>{
  const result=partitionStudentPatch({uid:'foreign',email:'foreign@example.org',adminRole:'super_admin',displayName:'Student',skills:['Python'],academicScore:'9.2',notificationCategories:{personalReminders:true,isAdmin:true}});
  expect(result.core).toEqual({displayName:'Student',skills:['Python']});
  expect(result.extended).toEqual({academicScore:'9.2',notificationCategories:{personalReminders:true}});
  expect(()=>partitionStudentPatch({skills:['Python',4]})).toThrow();
  expect(()=>partitionStudentPatch({githubUrl:'javascript:alert(1)'})).toThrow();
 });
 it('persists structured examQualifications in private extended state, syncs qualifiedExams, and rejects invalid exam payloads',()=>{
  const parsed=partitionStudentPatch({
   examQualifications:[
    {exam:'GATE',paper:'CS',score:'742 / 1000',year:'2026',validity:'Valid 3 years'},
    {exam:'TCS iON NQT',paper:'Cognitive + IT',score:'82%',year:'2026',validity:'Valid 2 years'},
   ],
  });
  expect(parsed.core).toEqual({qualifiedExams:['GATE','TCS iON NQT']});
  expect(parsed.extended.examQualifications).toEqual([
   {exam:'GATE',paper:'CS',score:'742 / 1000',year:'2026',validity:'Valid 3 years'},
   {exam:'TCS iON NQT',paper:'Cognitive + IT',score:'82%',year:'2026',validity:'Valid 2 years'},
  ]);
  expect(()=>partitionStudentPatch({examQualifications:[{exam:'GATE',year:'not-a-year'}]})).toThrow();
  expect(()=>partitionStudentPatch({examQualifications:[{exam:''}]})).toThrow();
  expect(()=>partitionStudentPatch({examQualifications:'GATE'})).toThrow();
 });
 it('excludes foreign tracker ownership and reconciled tombstones',()=>{
  const record={userId:'uid-a',opportunityId:'opp-1',stage:'Saved',notes:'Private',history:[]};
  expect(normalizeOwnedApplication('a',record,'uid-b')).toBeNull();
  expect(normalizeOwnedApplication('a',record,'uid-a',{deleted:true})).toBeNull();
  expect(normalizeOwnedApplication('a',record,'uid-a')?.userId).toBe('uid-a');
 });
 it('requires typed organization opportunity inputs and rejects unsafe links',()=>{
  expect(()=>parseOpportunitySubmission({category:'Internships',workMode:'Remote',deadlineType:'Officially announced',compensationType:'Stipend',applicationUrl:'javascript:alert(1)',officialSourceUrl:'https://example.org'})).toThrow();
  expect(()=>parseOpportunitySubmission({category:'Internships',workMode:'Remote',deadlineType:'invented',compensationType:'Stipend'})).toThrow();
 });
 it('stores irreversible fixed-length token digests rather than raw credentials',()=>{
  expect(authTokenDigest('sample-access-token')).toHaveLength(64);
  expect(authTokenDigest('sample-access-token')).not.toContain('sample');
  expect(authTokenDigest('sample-access-token')).not.toBe(authTokenDigest('different-token'));
 });
 it('persists structured examQualifications in extended state and validates score, paper, year and validity',()=>{
  const result=partitionStudentPatch({
   examQualifications:[
    {exam:'TCS iON NQT',paper:'Cognitive + IT',score:'84%',year:'2026',validity:'Valid 2 years'},
    {exam:'GATE',paper:'CS',score:'742',year:'2026',validity:'Valid until Mar 2029'},
   ],
  });
  expect(result.core).toEqual({qualifiedExams:['TCS iON NQT','GATE']});
  expect(result.extended).toEqual({
   examQualifications:[
    {exam:'TCS iON NQT',paper:'Cognitive + IT',score:'84%',year:'2026',validity:'Valid 2 years'},
    {exam:'GATE',paper:'CS',score:'742',year:'2026',validity:'Valid until Mar 2029'},
   ],
  });
  expect(()=>partitionStudentPatch({examQualifications:[{exam:'GATE',year:'9999'}]})).toThrow();
  expect(()=>partitionStudentPatch({examQualifications:'invalid'})).toThrow();
 });
});

describe('Private outcome reason read boundary', () => {
 it('rejects unknown or contradictory reasons and respects an explicit clear', () => {
  const base = {userId:'uid-a',opportunityId:'opp-1',stage:'Interested'};
  expect(normalizeOwnedApplication('a',base,'uid-a',{notAppliedReason:'broken_link'})?.notAppliedReason).toBe('broken_link');
  expect(normalizeOwnedApplication('a',base,'uid-a',{notAppliedReason:'invalid'})?.notAppliedReason).toBeNull();
  expect(normalizeOwnedApplication('a',{...base,stage:'Interview'},'uid-a',{notAppliedReason:'expired'})?.notAppliedReason).toBeNull();
  expect(normalizeOwnedApplication('a',{...base,notAppliedReason:'expired'},'uid-a',{notAppliedReason:null})?.notAppliedReason).toBeNull();
 });
});
