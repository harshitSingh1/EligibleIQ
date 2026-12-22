import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_APP_THEME,
  THEME_STORAGE_KEY,
  LIGHT_THEME_PALETTE,
  DARK_THEME_PALETTE,
  getStoredThemePreference,
  setThemePreference,
  toggleThemePreference,
  resetThemePreferenceStore,
  getThemeInitScript,
} from '@/lib/theme/theme-manager';
import {
  ONBOARDING_STEPS_META,
  normalizeStudentPassport,
  validatePassportSection,
  calculatePassportCompleteness,
  summarizePassportCatalogImpact,
  deriveAcademicStageFromEducation,
} from '@/lib/passport/passport-engine';
import {
  DEFAULT_STUDENT_PROFILE,
  INITIAL_OPPORTUNITIES,
  StudentProfile,
  evaluateEligibility,
} from '@/lib/opportunities-data';
import { buildComprehensiveEligibilityBreakdown } from '@/lib/detail/detail-engine';

describe('Prompt 11 — Light Mode Default, Theme Toggle & EligibleIQ D01.01 Typography', () => {
  it('defaults to light mode for first-time visitors and persists theme toggles in storage', () => {
    resetThemePreferenceStore();

    expect(DEFAULT_APP_THEME).toBe('light');
    expect(LIGHT_THEME_PALETTE.bgPage).toBe('#F8FAFC');
    expect(LIGHT_THEME_PALETTE.surfacePrimary).toBe('#FFFFFF');
    expect(LIGHT_THEME_PALETTE.textPrimary).toBe('#172033');
    expect(LIGHT_THEME_PALETTE.accentPrimary).toBe('#6D4AFF');
    expect(DARK_THEME_PALETTE.bgPage).toBe('#0B1020');

    // First visit with empty storage -> Light mode
    expect(getStoredThemePreference()).toBe('light');

    // Toggle light -> dark
    const toggledToDark = toggleThemePreference(getStoredThemePreference());
    expect(toggledToDark).toBe('dark');
    expect(getStoredThemePreference()).toBe('dark');

    // Explicit set back to light
    setThemePreference('light');
    expect(getStoredThemePreference()).toBe('light');

    // Init script prevents flash of wrong theme and defaults to light
    const initScript = getThemeInitScript();
    expect(initScript).toContain(THEME_STORAGE_KEY);
    expect(initScript).toContain('data-theme');
  });

  it('configures Space Grotesk, DM Sans, and Instrument Serif typography with display=swap and light-first theme default', () => {
    const layoutSource = fs.readFileSync(
      path.join(process.cwd(), 'app/layout.tsx'),
      'utf8'
    );
    const globalsCss = fs.readFileSync(
      path.join(process.cwd(), 'app/globals.css'),
      'utf8'
    );

    expect(layoutSource).toContain('Space+Grotesk');
    expect(layoutSource).toContain('DM+Sans');
    expect(layoutSource).toContain('Instrument+Serif');
    expect(layoutSource).toContain('display=swap');
    expect(layoutSource).toContain('data-theme="light"');

    expect(globalsCss).toContain('"Space Grotesk"');
    expect(globalsCss).toContain('"DM Sans"');
    expect(globalsCss).toContain('"Instrument Serif"');
    expect(globalsCss).toContain('--font-display');
    expect(globalsCss).toContain('--font-sans');
    expect(globalsCss).toContain('--font-serif');
  });

  it('renders a dedicated accessible ThemeToggle in shared site header', () => {
    const toggleSource = fs.readFileSync(
      path.join(process.cwd(), 'components/ThemeToggle.tsx'),
      'utf8'
    );
    const appSource = fs.readFileSync(
      path.join(process.cwd(), 'components/SiteNavigation.tsx'),
      'utf8'
    );

    expect(toggleSource).toContain('data-testid="theme-toggle-button"');
    expect(toggleSource).toContain('Switch to dark mode');
    expect(toggleSource).toContain('Switch to light mode');
    expect(appSource).toMatch(/<ThemeToggle\s*\/>/);
  });
});

describe('Prompt 11 — Student Onboarding & Eligibility Passport Engine', () => {
  it('defines the 5-step onboarding progression: Education -> Skills -> Goals -> Preferences -> Review', () => {
    expect(ONBOARDING_STEPS_META.map((s) => s.id)).toEqual([
      'education',
      'skills',
      'goals',
      'preferences',
      'review',
    ]);
    expect(ONBOARDING_STEPS_META.map((s) => s.shortLabel)).toEqual([
      'Education',
      'Skills',
      'Goals',
      'Preferences',
      'Review',
    ]);
  });

  it('validates education fields sensibly, supports school/undergraduate/graduated students, and keeps academic score optional', () => {
    const validUndergrad = normalizeStudentPassport({
      ...DEFAULT_STUDENT_PROFILE,
      educationStatus: 'Undergraduate',
      institution: 'My university',
      degree: 'B.Tech / B.E.',
      branch: 'Computer Science & Engineering',
      graduationYear: 2027,
      academicScore: '', // Optional!
    });
    expect(validatePassportSection('education', validUndergrad).valid).toBe(true);

    // Invalid graduation year
    const invalidGradYear = {
      ...validUndergrad,
      graduationYear: 1995,
    };
    const gradYearValidation = validatePassportSection('education', invalidGradYear);
    expect(gradYearValidation.valid).toBe(false);
    expect(gradYearValidation.errors.graduationYear).toBeDefined();

    // School student does not require college branch/specialization
    const schoolStudent = normalizeStudentPassport({
      ...DEFAULT_STUDENT_PROFILE,
      educationStatus: 'School / Pre-university',
      degree: 'B.Sc / BCA',
      branch: '',
      graduationYear: 2029,
    });
    expect(validatePassportSection('education', schoolStudent).valid).toBe(true);

    // Invalid CGPA score (>10 on 10-point scale) is caught when entered
    const invalidCgpa = {
      ...validUndergrad,
      academicScore: '11.5',
      academicScoreType: 'CGPA (10-point)' as const,
    };
    expect(validatePassportSection('education', invalidCgpa).valid).toBe(false);
  });

  it('separates skills user has from skills user wants to learn and validates optional URLs', () => {
    const profileWithSkills = normalizeStudentPassport({
      ...DEFAULT_STUDENT_PROFILE,
      skills: ['TypeScript', 'Python'],
      skillsToLearn: ['Rust', 'Kubernetes'],
      githubUrl: 'https://github.com/aaravsharma',
      portfolioUrl: '',
    });

    expect(profileWithSkills.skills).toEqual(['TypeScript', 'Python']);
    expect(profileWithSkills.skillsToLearn).toEqual(['Rust', 'Kubernetes']);
    expect(validatePassportSection('skills', profileWithSkills).valid).toBe(true);

    const invalidUrlProfile = {
      ...profileWithSkills,
      githubUrl: 'not-a-valid-url',
    };
    const urlCheck = validatePassportSection('skills', invalidUrlProfile);
    expect(urlCheck.valid).toBe(false);
    expect(urlCheck.errors.githubUrl).toBeDefined();
  });

  it('calculates transparent profile completeness without penalizing optional sensitive fields', () => {
    const completeCoreProfile = normalizeStudentPassport({
      ...DEFAULT_STUDENT_PROFILE,
      educationStatus: 'Undergraduate',
      institution: 'NIT Trichy',
      areasOfInterest: ['Data science'],
      preferredIndustries: ['Technology'],
      skills: ['Python', 'TypeScript', 'SQL'],
      opportunityTypesOfInterest: ['Internships', 'Scholarships'],
      preferredRoles: ['Software Engineering'],
      preferredWorkModes: ['Remote', 'Hybrid'],
      preferredLocations: ['Bengaluru'],
      // Leave optional sensitive fields as 'Not provided'
      nationalityEligibility: 'Not provided',
      ageRangeEligibility: 'Not provided',
      genderEligibility: 'Not provided',
      incomeBracketEligibility: 'Not provided',
    });

    const completeness = calculatePassportCompleteness(completeCoreProfile);
    expect(completeness.overallPercentage).toBe(100);
    expect(completeness.calculationExplanation).toContain(
      'Optional sensitive fields and non-applicable conditional fields never reduce your score'
    );
  });

  it('derives academicStage accurately when educationStatus changes', () => {
    expect(
      deriveAcademicStageFromEducation('Graduated / Alumni', 'Third Year')
    ).toBe('Recent Graduate');
    expect(
      deriveAcademicStageFromEducation('School / Pre-university', 'Third Year')
    ).toBe('First Year');
  });
});

describe('Prompt 11 — 4-State Eligibility Evaluation & Opportunity Detail Concise Summaries', () => {
  const isroOpp = INITIAL_OPPORTUNITIES.find((o) => o.id === 'opp-isro-nrsc-2026')!;
  const razorpayOpp = INITIAL_OPPORTUNITIES.find((o) => o.id === 'opp-razorpay-winter-2027')!;

  it('returns "Not evaluated" when core education fields are completely empty', () => {
    const emptyProfile: StudentProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      academicStage: '' as StudentProfile['academicStage'],
      degree: '',
      graduationYear: 0,
    };

    const result = evaluateEligibility(razorpayOpp, emptyProfile);
    expect(result.passportState).toBe('Not evaluated');
    expect(result.status).toBe('Potential match / Needs confirmation');
  });

  it('never marks a user definitively "Eligible" when graduation year is missing', () => {
    const missingGradYearProfile: StudentProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      graduationYear: 0,
    };

    const result = evaluateEligibility(razorpayOpp, missingGradYearProfile);
    expect(result.status).not.toBe('Eligible');
    expect(result.passportState).toBe('More information needed');
  });

  it('evaluates optional academic score cutoffs honestly across all 3 score states', () => {
    // 1. Score not provided -> More information needed
    const noScoreProfile = normalizeStudentPassport({
      ...DEFAULT_STUDENT_PROFILE,
      academicStage: 'Third Year',
      degree: 'B.Tech / B.E.',
      graduationYear: 2027,
      skills: ['Python', 'Machine Learning'],
      academicScore: '',
    });
    const noScoreEval = evaluateEligibility(isroOpp, noScoreProfile);
    expect(noScoreEval.passportState).toBe('More information needed');

    const noScoreDetail = buildComprehensiveEligibilityBreakdown(isroOpp, noScoreProfile);
    const noScoreTexts = (noScoreDetail.conciseSummaryBullets || []).map((b) => b.text);
    expect(noScoreTexts).toContain(
      "The opportunity lists a minimum score, but you haven't provided your academic score."
    );
    expect(noScoreTexts).toContain(
      'Check the official eligibility rules before applying.'
    );

    // 2. Score provided and meets cutoff (8.2 CGPA >= 6.84 CGPA) -> Likely eligible
    const passingScoreProfile = normalizeStudentPassport({
      ...noScoreProfile,
      academicScore: '8.2',
      academicScoreType: 'CGPA (10-point)',
    });
    const passingEval = evaluateEligibility(isroOpp, passingScoreProfile);
    expect(passingEval.passportState).toBe('Likely eligible');
    expect(passingEval.status).toBe('Eligible');

    const passingDetail = buildComprehensiveEligibilityBreakdown(isroOpp, passingScoreProfile);
    const passingTexts = (passingDetail.conciseSummaryBullets || []).map((b) => b.text);
    expect(passingTexts).toContain(
      'Your graduation year matches the stated requirement.'
    );
    expect(passingTexts).toContain(
      'Your academic score meets the stated minimum requirement.'
    );

    // 3. Score provided and below cutoff (5.9 CGPA < 6.84 CGPA) -> Potential mismatch
    const lowScoreProfile = normalizeStudentPassport({
      ...noScoreProfile,
      academicScore: '5.9',
      academicScoreType: 'CGPA (10-point)',
    });
    const lowEval = evaluateEligibility(isroOpp, lowScoreProfile);
    expect(lowEval.passportState).toBe('Potential mismatch');
    expect(lowEval.status).toBe('Not eligible');
  });

  it('summarizes catalog impact across all 4 eligibility states', () => {
    const summary = summarizePassportCatalogImpact(
      INITIAL_OPPORTUNITIES,
      DEFAULT_STUDENT_PROFILE
    );
    const activeTotal = INITIAL_OPPORTUNITIES.filter(
      (o) => o.status === 'published' && !o.isDemoData
    ).length;
    expect(
      summary.likelyEligibleCount +
        summary.moreInfoNeededCount +
        summary.potentialMismatchCount +
        summary.notEvaluatedCount
    ).toBe(activeTotal);
  });
});
