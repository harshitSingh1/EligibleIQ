import { expect, test } from 'bun:test';
import { DEFAULT_STUDENT_PROFILE, EMPTY_STUDENT_PROFILE, omitUnsetEducation, withoutDemoPassport } from '../../opportunities-data';
import { calculatePassportCompleteness, normalizeStudentPassport } from '../passport-engine';

test('a new account gets no invented education, skills, goals or progress', () => {
  const p = normalizeStudentPassport({ uid: 'new', displayName: 'New member' });
  expect(p.degree).toBe('');
  expect(p.institution).toBe('');
  expect(p.skills).toEqual([]);
  expect(p.preferredRoles).toEqual([]);
  expect(p.interests).toEqual([]);
  expect(p.onboardingCompleted).toBe(false);
  expect(calculatePassportCompleteness(p).overallPercentage).toBe(0);
  const patch = {...p};
  omitUnsetEducation(patch);
  expect('graduationYear' in patch).toBe(false);
  expect('academicStage' in patch).toBe(false);
});

test('discard only the old example, preserving identity and custom data', () => {
  const old = {...DEFAULT_STUDENT_PROFILE, uid:'member', displayName:'User'};
  const cleaned = withoutDemoPassport(old);
  expect(cleaned.uid).toBe('member');
  expect(cleaned.degree).toBe('');
  expect(calculatePassportCompleteness(cleaned).overallPercentage).toBe(0);
  const changed = {...old, institution:'My university'};
  expect(withoutDemoPassport(changed)).toEqual(changed);
  expect(calculatePassportCompleteness({...EMPTY_STUDENT_PROFILE, skills:['SQL']}).overallPercentage).toBeGreaterThan(0);
});
