import { expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EligibilityPassportWorkspace } from '../../../components/EligibilityPassportWorkspace';
import { mergeCloudAndLocalProfile } from '../../dashboard/dashboard-selectors';
import { clearMaukaLoopLocalData } from '../../settings/settings-engine';
import { DEFAULT_STUDENT_PROFILE, EMPTY_STUDENT_PROFILE, omitUnsetEducation, withoutDemoPassport } from '../../opportunities-data';
import { calculatePassportCompleteness, normalizeStudentPassport } from '../passport-engine';

test('quick setup can reach full completion with no experience or alerts', () => {
  const profile = normalizeStudentPassport({ ...EMPTY_STUDENT_PROFILE, educationStatus: 'Undergraduate',
    degree: 'LLB', branch: 'Law', institution: 'College', graduationYear: 2027, academicStage: 'Third Year',
    interests: ['Internships'], skills: ['Research'], areasOfInterest: ['Research'], preferredIndustries: ['Law'],
    preferredRoles: ['Intern'], preferredLocations: ['Delhi'], preferredWorkModes: ['Remote'], onboardingCompleted: true });
  expect(calculatePassportCompleteness(profile).overallPercentage).toBe(100);
  expect(calculatePassportCompleteness({ ...profile, educationStatus: 'School / Pre-university',
    academicStage: EMPTY_STUDENT_PROFILE.academicStage, branch: '' }).overallPercentage).toBe(100);
});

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
  const old = {
    ...DEFAULT_STUDENT_PROFILE,
    uid: 'member',
    displayName: 'User',
    courseName: DEFAULT_STUDENT_PROFILE.degree,
    currentSemester: DEFAULT_STUDENT_PROFILE.academicStage,
    opportunityTypesOfInterest: ['Internships', 'Scholarships', 'Hackathons', 'Research opportunities'],
    preferredRoles: ['Software Engineering Intern', 'Research Intern / Fellow'],
  };
  const cleaned = withoutDemoPassport(old);
  expect(cleaned.uid).toBe('member');
  expect(cleaned.degree).toBe('');
  expect(cleaned.courseName).toBe('');
  expect(cleaned.currentSemester).toBe('');
  expect(cleaned.opportunityTypesOfInterest).toEqual([]);
  expect(cleaned.preferredRoles).toEqual([]);
  expect(calculatePassportCompleteness(cleaned).overallPercentage).toBe(0);
  const changed = {...old, institution:'My university'};
  expect(withoutDemoPassport(changed)).toEqual(changed);
  expect(calculatePassportCompleteness({...EMPTY_STUDENT_PROFILE, skills:['SQL']}).overallPercentage).toBeGreaterThan(0);
});

test('old local sample cannot refill a blank cloud account or overwrite real choices', () => {
  const local = { ...DEFAULT_STUDENT_PROFILE, educationStatus: 'Undergraduate' as const,
    programmingLanguages: ['TypeScript', 'Python', 'SQL'], toolsAndTechnologies: ['React', 'Git'] };
  const blank = mergeCloudAndLocalProfile({ ...EMPTY_STUDENT_PROFILE, displayName: 'Sam' }, local, 'sam');
  expect(blank.displayName).toBe('Sam');
  expect(blank.skills).toEqual([]);
  expect(blank.interests).toEqual([]);
  expect(calculatePassportCompleteness(blank).overallPercentage).toBe(0);
  const restored = normalizeStudentPassport(local);
  expect(restored.displayName).toBe('');
  expect(restored.programmingLanguages).toEqual([]);
  expect(restored.toolsAndTechnologies).toEqual([]);
  expect(calculatePassportCompleteness(restored).overallPercentage).toBe(0);
  const real = mergeCloudAndLocalProfile({ degree: 'LLB', skills: ['Writing'] }, local, 'sam');
  expect(real.degree).toBe('LLB');
  expect(real.skills).toEqual(['Writing']);
  expect(real.institution).toBe('');
});

test('empty cloud/local merge and local data reset never fall back to demo seed data', () => {
  const merged = mergeCloudAndLocalProfile(null, null, 'new-uid');
  expect(merged.uid).toBe('new-uid');
  expect(merged.degree).toBe('');
  expect(merged.skills).toEqual([]);
  expect(merged.onboardingCompleted).toBe(false);

  const cleared = clearMaukaLoopLocalData(null);
  expect(cleared.resetProfile.degree).toBe('');
  expect(cleared.resetProfile.skills).toEqual([]);
  expect(cleared.resetProfile.onboardingCompleted).toBe(false);
});

test('redesigned EligibilityPassportWorkspace uses one complete form for new and returning students', () => {
  const blankProfile = normalizeStudentPassport({ uid: 'fresh', displayName: 'Fresh User' });

  const onboardingHtml = renderToStaticMarkup(
    React.createElement(EligibilityPassportWorkspace, {
      profile: blankProfile,
      opportunities: [],
      isAuthenticated: true,
      onSaveProfile: () => {},
      onExploreOpportunities: () => {},
    })
  );
  expect(onboardingHtml).toContain('data-testid="onboarding-intro-screen"');
  expect(onboardingHtml).toContain('Quick Passport Setup');
  expect(onboardingHtml).toContain('0%');
  expect(onboardingHtml).not.toContain('(Optional)');

  const overviewHtml = renderToStaticMarkup(
    React.createElement(EligibilityPassportWorkspace, {
      profile: blankProfile,
      opportunities: [],
      isAuthenticated: true,
      initialMode: 'overview',
      onSaveProfile: () => {},
      onExploreOpportunities: () => {},
    })
  );
  expect(overviewHtml).toContain('data-testid="reset-passport-trigger-btn"');
  expect(overviewHtml).toContain('Start fresh');
  for (const html of [onboardingHtml, overviewHtml]) {
    expect(html.match(/<form\b/g)).toHaveLength(1);
    expect(html).not.toContain('passport-tab-');
    expect(html).not.toContain('(Optional)');
    for (const label of ['Main interests', 'Preferred industries', 'Target roles', 'Skills', 'Work mode', 'Exam scorecards']) {
      expect(html).toContain('aria-label="' + label + '"');
    }
    for (const value of ['Remote','Hybrid','On-site','Research','Legal Intern','GATE','LinkedIn','Active backlogs','Save Passport']) {
      expect(html).toContain(value);
    }
  }
});

test('both forms simplify graduate questions and combine existing skills',()=>{
  for(const initialMode of ['overview','onboarding'] as const){
    const html=renderToStaticMarkup(React.createElement(EligibilityPassportWorkspace,{
      initialMode,profile:{...EMPTY_STUDENT_PROFILE,educationStatus:'Graduated / Alumni',
        skills:['Python'],programmingLanguages:['Python','R'],toolsAndTechnologies:['Git'],nonTechnicalSkills:['Leadership'],
        examQualifications:[{exam:'GATE',year:'2025',month:'03',score:'75 / 100',validity:'36 months'}]},
      opportunities:[],isAuthenticated:true,onSaveProfile:()=>{},onExploreOpportunities:()=>{}
    }));
    for(const label of ['Course name','Semester','Graduation timeline','Programming languages','Skills to learn','Catalogue categories','Deadline reminders','Age range','Age in years','Quiet hours','Experience level']){
      expect(html).not.toContain('>'+label+'<');
    }
    for(const text of ['Skills: Python, R, Git, Leadership','All (Pan-India)','Date of birth','Scored marks','Total marks','2025-03','Validity in months']){
      expect(html).toContain(text);
    }
  }
});
