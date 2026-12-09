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
});
