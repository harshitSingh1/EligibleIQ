import { describe, expect, it } from 'bun:test';
import {
  evaluateDegreeRequirement, extractNamedDegreeLabels,
  hasExactDegreeReconciliationNeeded, EXACT_DEGREE_OPTIONS,
} from '../degree-qualifications';

describe('Qualification taxonomy and conservative legacy matching', () => {
  it('extracts separately named qualifications and never implies unrelated ones', () => {
    expect(extractNamedDegreeLabels('B.Tech, BCA & MCA freshers can apply.')).toEqual(['B.Tech / B.E.', 'BCA', 'MCA']);
    expect(extractNamedDegreeLabels('Bachelor of Science or Master of Computer Applications')).toEqual(['B.Sc', 'MCA']);
    expect(extractNamedDegreeLabels('MBA or PGDM')).toEqual(['MBA', 'PGDM']);
    expect(extractNamedDegreeLabels('B.Com or BBA')).toEqual(['B.Com', 'BBA']);
    expect(extractNamedDegreeLabels('Chartered Accountant or CFA')).toEqual([]);
    expect(EXACT_DEGREE_OPTIONS).not.toContain('B.Sc / BCA');
  });

  it('distinguishes exact degrees without broadening grouped Passport values', () => {
    expect(evaluateDegreeRequirement('BCA', ['BCA'])).toBe('Pass');
    expect(evaluateDegreeRequirement('B.Sc', ['BCA'])).toBe('Fail');
    expect(evaluateDegreeRequirement('M.Tech / M.E.', ['MCA'])).toBe('Fail');
    expect(evaluateDegreeRequirement('MBA', ['PGDM'])).toBe('Fail');
    expect(evaluateDegreeRequirement('B.Sc / BCA', ['BCA'])).toBe('Unknown');
    expect(evaluateDegreeRequirement('BCA', ['B.Sc / BCA'])).toBe('Unknown');
    expect(evaluateDegreeRequirement('B.Sc / BCA', ['B.Sc', 'BCA'])).toBe('Pass');
    expect(evaluateDegreeRequirement('B.Tech Computer Science', ['B.Tech / B.E.'])).toBe('Pass');
    expect(evaluateDegreeRequirement('MCA', ['all undergraduate'])).toBe('Fail');
    expect(evaluateDegreeRequirement('BCA', ['all undergraduate'])).toBe('Pass');
    expect(evaluateDegreeRequirement('', ['BCA'])).toBe('Unknown');
    expect(evaluateDegreeRequirement('BCA', ["Bachelor's degree in a related field"])).toBe('Unknown');
  });

  it('flags old grouped proposals and exact-degree drift for evidence-backed repair', () => {
    expect(hasExactDegreeReconciliationNeeded(['B.Sc / BCA'], ['BCA'])).toBe(true);
    expect(hasExactDegreeReconciliationNeeded(['BCA'], ['BCA', 'MCA'])).toBe(true);
    expect(hasExactDegreeReconciliationNeeded(['M.Tech / MCA'], [])).toBe(true);
    expect(hasExactDegreeReconciliationNeeded(['BCA', 'MCA'], ['MCA', 'BCA'])).toBe(false);
    expect(hasExactDegreeReconciliationNeeded(['B.Tech / B.E.'], [])).toBe(false);
  });
});
