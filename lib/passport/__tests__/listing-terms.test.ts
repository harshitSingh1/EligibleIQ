import {test,expect} from 'bun:test';
import {evaluateHardOpportunityEligibility as evaluate} from '../eligibility-recommendation-engine';
import {EMPTY_STUDENT_PROFILE, type OpportunityRecord} from '@/lib/opportunities-data';
import {experienceLabel,withListingTerms} from '../listing-terms';
import {toOpening} from '@/lib/ingestion/employer-feed';
import {mergeEmployerFeed} from '@/components/EmployerFeed';

const person={...EMPTY_STUDENT_PROFILE,degree:'B.Tech / B.E.',graduationYear:2027,experienceMonths:0};
const board={provider:'greenhouse' as const,slug:'example',employer:'Example'};
function posting(content:string,id=41) {
  const o=toOpening(board,{id,title:'Operations Associate',location:{name:'Bengaluru, India'},content},Date.now());
  if(!o) throw Error('Expected a relevant role');
  return o;
}
const stripe='Minimum requirements: 0-2 years of experience in recruitment coordination. This role requires candidates who can work flexible hours in a 24/7 shift environment. Fresher or previous scheduling experience. Willingness to travel up to 30% during peak recruiting cycles. Ability to work in any shift between 6am to 10pm.';
const celonis='What You Need: Excellent communication skills. Extensive internship experience or 1-2 years of full-time work experience. Ideally at the intersection of business and technology.';

test('explicit experience can match despite omitted degrees, stages and batches',()=>{
  const o=posting(stripe);
  expect(experienceLabel(o)).toBe('0–2 years');
  expect(o.workConditions).toHaveLength(3);
  expect(evaluate(o,person).outcome).toBe('eligible');
  expect(evaluate(o,{...person,experienceMonths:25}).outcome).toBe('potential_mismatch');
  expect(evaluate({...o,minCgpa:8},person).outcome).toBe('more_information_needed');
  expect(evaluate({...o,eligibleBatches:[2025]},person).outcome).toBe('potential_mismatch');
  expect(evaluate({...o,ambiguousEligibilityNote:'Conflicting batch requirements'},person).outcome).toBe('more_information_needed');
  expect(evaluate(o,EMPTY_STUDENT_PROFILE).outcome).toBe('not_evaluated');
});
test('alternative internship route is never a zero-experience guarantee or a rejection',()=>{
  const o=posting(celonis,42);
  expect(experienceLabel(o)).toBe('1–2 years full-time or extensive internship experience');
  expect(evaluate(o,person).outcome).toBe('more_information_needed');
  expect(evaluate(o,{...person,experienceMonths:12}).outcome).toBe('eligible');
  expect(evaluate({...o,internshipAlternative:undefined},person).outcome).toBe('potential_mismatch');
});
test('a preference alone cannot qualify a student',()=>{
  const o:OpportunityRecord={...posting(stripe),experienceRequirementStatus:'unknown',minExperienceMonths:undefined,maxExperienceMonths:null,requiredSkills:['Python']};
  expect(evaluate(o,person).outcome).not.toBe('eligible');
});
test('keep reviewed identity and merge live details only on the same posting',()=>{
  const live=posting(stripe);
  const reviewed={...live,id:'manual',minExperienceMonths:undefined,maxExperienceMonths:null,workConditions:undefined,experienceRequirementStatus:'unknown' as const};
  const merged=mergeEmployerFeed([reviewed],[live],Date.now());
  expect(merged).toHaveLength(1);
  expect(merged[0].id).toBe('manual');
  expect(experienceLabel(merged[0])).toBe('0–2 years');
  expect(withListingTerms({...reviewed,officialUrl:'https://example.com',applicationUrl:undefined},live).minExperienceMonths).toBeUndefined();
});

test('missing preferred skills do not block an otherwise eligible profile',()=>{
  const o={...posting(stripe),requiredSkills:['Recruitment Coordination'],skillsAreMandatory:false};
  const p={...person,skills:['Python']};
  expect(evaluate(o,p).outcome).toBe('eligible');
  expect(evaluate({...o,skillsAreMandatory:true},p).outcome).toBe('potential_mismatch');
});
test('reviewed source links retain full ranges and alternative routes',()=>{
  const o=posting(stripe);
  const c=withListingTerms({...o,officialUrl:'https://job-boards.greenhouse.io/celonis/jobs/7784391003?gh_jid=7784391003',ambiguousEligibilityNote:'Requires either extensive internship experience or 1-2 years of full-time work experience; specific graduation years, salary, and closing date are not disclosed.'});
  expect(evaluate(c,person).outcome).toBe('more_information_needed');
  expect(evaluate(c,{...person,experienceMonths:18}).outcome).toBe('eligible');
  const s=withListingTerms({...o,officialUrl:'https://stripe.com/jobs/search?gh_jid=8447243',ambiguousEligibilityNote:'Degree discipline and graduation year are not restricted in the official job posting; role notes flexible hours in a 24/7 shift environment.'});
  expect(evaluate(s,person).outcome).toBe('eligible');
});