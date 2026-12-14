/**
 * MaukaLoop — Student Onboarding & Eligibility Passport Engine (Prompt 11)
 * Provides step validation, conditional education logic, profile completeness
 * calculation, and truthful Passport-to-Opportunity eligibility mapping.
 */

import {
  AcademicScoreTypeOption,
  AcademicStage,
  DEFAULT_STUDENT_PROFILE,
  EducationStatusOption,
  OpportunityCategory,
  OpportunityRecord,
  PassportEligibilityState,
  StudentProfile,
  evaluateEligibility,
} from '@/lib/opportunities-data';
import {
  syncExamPassportFields,
  validateExamQualificationsList,
} from '@/lib/passport/exam-passport';

export type OnboardingStepId =
  | 'intro'
  | 'education'
  | 'skills'
  | 'goals'
  | 'preferences'
  | 'review'
  | 'complete';

export type PassportSectionId =
  | 'education'
  | 'skills'
  | 'goals'
  | 'preferences';

export const ONBOARDING_STEPS_META: {
  id: Exclude<OnboardingStepId, 'intro' | 'complete'>;
  stepNumber: number;
  shortLabel: string;
  title: string;
  subtitle: string;
}[] = [
  {
    id: 'education',
    stepNumber: 1,
    shortLabel: 'Education',
    title: 'Education & Academic Timeline',
    subtitle:
      'Used to match degree streams, current academic year, and graduation batch requirements.',
  },
  {
    id: 'skills',
    stepNumber: 2,
    shortLabel: 'Skills',
    title: 'Skills, Tools & Experience',
    subtitle:
      'Highlights technical and domain skill overlap and separates skills you have from skills you want to learn.',
  },
  {
    id: 'goals',
    stepNumber: 3,
    shortLabel: 'Goals',
    title: 'Career Goals & Opportunity Interests',
    subtitle:
      'Prioritizes the categories, roles, domains, and work modes that fit your next step.',
  },
  {
    id: 'preferences',
    stepNumber: 4,
    shortLabel: 'Preferences',
    title: 'Preferences & Optional Eligibility Details',
    subtitle:
      'Set location preferences, deadline reminders, and optional eligibility criteria.',
  },
  {
    id: 'review',
    stepNumber: 5,
    shortLabel: 'Review',
    title: 'Review & Complete Your Passport',
    subtitle:
      'Verify your details before saving. You can edit any section at any time.',
  },
];

export const EDUCATION_STATUS_OPTIONS: EducationStatusOption[] = [
  'School / Pre-university',
  'Undergraduate',
  'Postgraduate',
  'Graduated / Alumni',
];

export const HIGHEST_QUALIFICATION_OPTIONS = [
  'Class 10 / Secondary',
  'Class 12 / Higher Secondary',
  'Diploma / Polytechnic',
  'Undergraduate Degree (B.Tech / B.E. / B.Sc / BCA / BA / B.Com)',
  'Postgraduate Degree (M.Tech / MCA / M.Sc / MBA)',
  'Doctoral / PhD',
];

export const ACADEMIC_SCORE_TYPES: AcademicScoreTypeOption[] = [
  'CGPA (10-point)',
  'GPA (4-point)',
  'Percentage (%)',
  'Other',
  'Not provided',
];

export const PROGRAMMING_LANGUAGE_OPTIONS = [
  'Python',
  'TypeScript',
  'JavaScript',
  'C++',
  'Java',
  'Go',
  'Rust',
  'SQL',
  'C',
  'R',
  'MATLAB',
  'Solidity',
];

export const TOOLS_AND_TECH_OPTIONS = [
  'React',
  'Next.js',
  'Node.js',
  'Git',
  'Linux',
  'Docker',
  'PyTorch',
  'TensorFlow',
  'AWS / Cloud',
  'Embedded Systems',
  'VLSI / Verilog',
  'Geospatial Analysis',
];

export const NON_TECHNICAL_SKILLS_OPTIONS = [
  'Technical Writing',
  'Problem Solving',
  'Research & Literature Review',
  'Product Thinking',
  'Team Leadership',
  'Public Speaking',
  'Data Storytelling',
  'Open Source Collaboration',
];

export const AREAS_OF_INTEREST_OPTIONS = [
  'Software & Distributed Systems',
  'Artificial Intelligence & ML',
  'Data Science & Analytics',
  'Space & Defence Research (ISRO/DRDO)',
  'Cybersecurity & Systems',
  'Core Electronics & Semiconductors',
  'FinTech & Quantitative Systems',
  'Public Policy & Social Impact',
];

export const OPPORTUNITY_TYPES_OF_INTEREST_OPTIONS = [
  'Internships',
  'Full-time jobs',
  'Graduate / fresher opportunities',
  'Scholarships',
  'Fellowships',
  'Hackathons',
  'Competitions',
  'Research opportunities',
  'Training programs',
  'Entrepreneurship programs',
  'Government / public-sector opportunities',
] as const;

export const PREFERRED_INDUSTRIES_OPTIONS = [
  'Product Software & Cloud',
  'AI & Deep Tech',
  'National Research Labs & Space',
  'FinTech & Banking',
  'Semiconductors & Robotics',
  'Higher Education & Academia',
  'Public Sector & Governance',
  'Open Source Foundations',
];

export const PREFERRED_ROLES_OPTIONS = [
  'Software Engineering Intern',
  'Full-Stack / Backend Developer',
  'Research Intern / Fellow',
  'Machine Learning / Data Intern',
  'Graduate Engineer Trainee (GET)',
  'Open Source Contributor',
  'Systems / Embedded Engineer',
  'Product & Strategy Analyst',
];

export const INDIAN_LOCATION_OPTIONS = [
  'Remote',
  'Bengaluru',
  'Hyderabad',
  'Pune',
  'Mumbai',
  'Delhi NCR',
  'Chennai',
  'Kolkata',
  'Ahmedabad',
  'Pan-India (Any Location)',
];

export const DEADLINE_REMINDER_OPTIONS = [
  '7 days before deadline',
  '48 hours urgent closing alert',
  'Day-of-deadline final check',
  'When annual program window opens',
];

/**
 * Maps human-readable opportunity types of interest to canonical OpportunityCategory values.
 */
export function mapOpportunityTypesToCategories(
  types: string[]
): OpportunityCategory[] {
  const mapped = new Set<OpportunityCategory>();
  for (const item of types) {
    const lower = item.toLowerCase();
    if (lower.includes('internship') && !lower.includes('research')) {
      mapped.add('Internships');
    }
    if (lower.includes('job') || lower.includes('fresher') || lower.includes('graduate')) {
      mapped.add('Jobs');
      mapped.add('Apprenticeships');
    }
    if (lower.includes('scholarship')) mapped.add('Scholarships');
    if (lower.includes('fellowship')) mapped.add('Fellowships');
    if (lower.includes('hackathon')) mapped.add('Hackathons');
    if (lower.includes('competition')) mapped.add('Competitions');
    if (lower.includes('research')) mapped.add('Research');
    if (lower.includes('training') || lower.includes('entrepreneurship')) {
      mapped.add('Student programs');
      mapped.add('Virtual experiences');
      mapped.add('Open source');
    }
    if (lower.includes('government') || lower.includes('public-sector')) {
      mapped.add('Government');
      mapped.add('Exam-based recruitment');
    }
  }
  return Array.from(mapped);
}

/**
 * Normalizes a partial or legacy StudentProfile into a complete StudentProfile
 * with safe defaults for all extended Onboarding & Passport fields.
 */
export function normalizeStudentPassport(
  raw?: Partial<StudentProfile> | null
): StudentProfile {
  const base = raw ? { ...DEFAULT_STUDENT_PROFILE, ...raw } : { ...DEFAULT_STUDENT_PROFILE };

  const inferredEduStatus: EducationStatusOption =
    base.educationStatus ||
    (base.academicStage === 'Recent Graduate' ||
    base.academicStage === 'Early Career (0-3 Yrs)'
      ? 'Graduated / Alumni'
      : base.degree && (base.degree.includes('M.Tech') || base.degree.includes('M.Sc') || base.degree.includes('PhD'))
      ? 'Postgraduate'
      : 'Undergraduate');

  const syncedExams = syncExamPassportFields({
    qualifiedExams: base.qualifiedExams,
    examQualifications: base.examQualifications,
  });

  return {
    ...base,
    qualifiedExams: syncedExams.qualifiedExams,
    examQualifications: syncedExams.examQualifications,
    educationStatus: inferredEduStatus,
    highestQualification:
      base.highestQualification ??
      (inferredEduStatus === 'Graduated / Alumni'
        ? 'Undergraduate Degree (B.Tech / B.E. / B.Sc / BCA / BA / B.Com)'
        : 'Class 12 / Higher Secondary'),
    courseName: base.courseName ?? base.degree ?? 'B.Tech / B.E.',
    currentSemester:
      base.currentSemester ??
      (inferredEduStatus === 'Graduated / Alumni' ? 'Graduated' : base.academicStage),
    academicScore: base.academicScore ?? '',
    academicScoreType: base.academicScoreType ?? 'Not provided',
    academicAchievements: base.academicAchievements ?? '',
    skills: Array.isArray(base.skills) ? base.skills : [],
    nonTechnicalSkills: Array.isArray(base.nonTechnicalSkills)
      ? base.nonTechnicalSkills
      : [],
    programmingLanguages: Array.isArray(base.programmingLanguages)
      ? base.programmingLanguages
      : base.skills.filter((s) =>
          PROGRAMMING_LANGUAGE_OPTIONS.some((p) => p.toLowerCase() === s.toLowerCase())
        ),
    toolsAndTechnologies: Array.isArray(base.toolsAndTechnologies)
      ? base.toolsAndTechnologies
      : base.skills.filter((s) =>
          TOOLS_AND_TECH_OPTIONS.some((t) => t.toLowerCase() === s.toLowerCase())
        ),
    areasOfInterest: Array.isArray(base.areasOfInterest)
      ? base.areasOfInterest
      : ['Software & Distributed Systems'],
    skillsToLearn: Array.isArray(base.skillsToLearn) ? base.skillsToLearn : [],
    portfolioUrl: base.portfolioUrl ?? '',
    githubUrl: base.githubUrl ?? '',
    linkedInUrl: base.linkedInUrl ?? '',
    experienceSummary: base.experienceSummary ?? '',
    certifications: Array.isArray(base.certifications) ? base.certifications : [],
    opportunityTypesOfInterest: Array.isArray(base.opportunityTypesOfInterest)
      ? base.opportunityTypesOfInterest
      : ['Internships', 'Scholarships', 'Hackathons', 'Research opportunities'],
    preferredIndustries: Array.isArray(base.preferredIndustries)
      ? base.preferredIndustries
      : ['Product Software & Cloud', 'National Research Labs & Space'],
    preferredRoles: Array.isArray(base.preferredRoles)
      ? base.preferredRoles
      : ['Software Engineering Intern', 'Research Intern / Fellow'],
    careerGoals: base.careerGoals ?? '',
    willingToRelocate: base.willingToRelocate ?? 'Flexible for funded roles',
    graduationTimeline:
      base.graduationTimeline ?? `May / June ${base.graduationYear || 2027}`,
    experienceLevel:
      base.experienceLevel ??
      (base.experienceMonths > 0
        ? 'Prior internship completed'
        : '1+ Academic / Open-source projects'),
    deadlineReminderPreferences: Array.isArray(base.deadlineReminderPreferences)
      ? base.deadlineReminderPreferences
      : ['7 days before deadline', '48 hours urgent closing alert'],
    nationalityEligibility: base.nationalityEligibility ?? 'Not provided',
    ageRangeEligibility: base.ageRangeEligibility ?? 'Not provided',
    genderEligibility: base.genderEligibility ?? 'Not provided',
    incomeBracketEligibility: base.incomeBracketEligibility ?? 'Not provided',
    lastUpdatedAt: base.lastUpdatedAt ?? '2026-11-01',
  };
}

/**
 * Validates URLs sensibly when provided (optional fields).
 */
export function isValidOptionalUrl(value?: string): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface StepValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

/**
 * Validates an individual Onboarding / Passport section with clear, helpful field-level messages.
 */
export function validatePassportSection(
  section: PassportSectionId,
  profile: StudentProfile
): StepValidationResult {
  const errors: Record<string, string> = {};

  if (section === 'education') {
    const eduStatus = profile.educationStatus || 'Undergraduate';

    if (!profile.degree || !profile.degree.trim()) {
      errors.degree = 'Please select your current or completed qualification.';
    }

    if (
      eduStatus !== 'School / Pre-university' &&
      (!profile.branch || !profile.branch.trim())
    ) {
      errors.branch =
        'Please enter your stream, branch, or specialization (e.g., Computer Science, ECE, Physics).';
    }

    const gradYear = Number(profile.graduationYear);
    if (!gradYear || Number.isNaN(gradYear) || gradYear < 2015 || gradYear > 2033) {
      errors.graduationYear =
        'Please select a valid graduation year between 2015 and 2033.';
    }

    // Optional academic score validation — never required, only checked if user entered a value
    const rawScore = (profile.academicScore || '').trim();
    if (rawScore.length > 0) {
      const numeric = Number(rawScore.replace(/%/g, ''));
      if (Number.isNaN(numeric) || numeric < 0 || numeric > 100) {
        errors.academicScore =
          'Enter a valid numeric score (e.g., 8.4 for CGPA or 82 for Percentage), or leave blank.';
      } else if (
        profile.academicScoreType === 'CGPA (10-point)' &&
        numeric > 10
      ) {
        errors.academicScore =
          'For a 10-point CGPA scale, enter a score between 0.0 and 10.0 (or switch score type to Percentage).';
      } else if (profile.academicScoreType === 'GPA (4-point)' && numeric > 4) {
        errors.academicScore =
          'For a 4-point GPA scale, enter a score between 0.0 and 4.0.';
      }
    }
  }

  if (section === 'skills') {
    if (!isValidOptionalUrl(profile.portfolioUrl)) {
      errors.portfolioUrl =
        'Enter a valid URL starting with https:// or http:// (or leave blank).';
    }
    if (!isValidOptionalUrl(profile.githubUrl)) {
      errors.githubUrl =
        'Enter a valid GitHub URL starting with https:// or http:// (or leave blank).';
    }
    if (!isValidOptionalUrl(profile.linkedInUrl)) {
      errors.linkedInUrl =
        'Enter a valid LinkedIn URL starting with https:// or http:// (or leave blank).';
    }
    const expMonths = Number(profile.experienceMonths);
    if (Number.isNaN(expMonths) || expMonths < 0 || expMonths > 120) {
      errors.experienceMonths =
        'Experience in months must be between 0 and 120.';
    }
    const examErrors = validateExamQualificationsList(profile.examQualifications);
    Object.assign(errors, examErrors);
  }

  if (section === 'goals') {
    const oppTypes = profile.opportunityTypesOfInterest || [];
    const interests = profile.interests || [];
    if (oppTypes.length === 0 && interests.length === 0) {
      errors.opportunityTypesOfInterest =
        'Select at least one opportunity type so MaukaLoop knows what to surface.';
    }
  }

  if (section === 'preferences') {
    if (
      !profile.preferredWorkModes ||
      profile.preferredWorkModes.length === 0
    ) {
      errors.preferredWorkModes =
        'Select at least one work mode preference (Remote, Hybrid, or On-site).';
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export interface PassportSectionCompletionSummary {
  id: PassportSectionId;
  title: string;
  status: 'complete' | 'partial' | 'empty';
  percentage: number;
  completedCount: number;
  applicableCount: number;
  summaryLine: string;
  missingOptionalItems: string[];
}

export interface MissingPassportRecommendation {
  id: string;
  sectionId: PassportSectionId;
  fieldLabel: string;
  whyItHelps: string;
}

export interface PassportCompletenessResult {
  overallPercentage: number;
  calculationExplanation: string;
  sections: Record<PassportSectionId, PassportSectionCompletionSummary>;
  missingRecommendations: MissingPassportRecommendation[];
}

/**
 * Calculates transparent, fair profile completeness (Prompt 11 Section 5.2).
 * - Based on meaningful, applicable fields across Education, Skills, Goals, and Preferences.
 * - Never penalizes optional sensitive fields (nationality, age, gender, income, academic score).
 * - Never penalizes conditional fields that do not apply to the user's education status.
 */
export function calculatePassportCompleteness(
  rawProfile: StudentProfile
): PassportCompletenessResult {
  const profile = normalizeStudentPassport(rawProfile);
  const eduStatus = profile.educationStatus || 'Undergraduate';
  const isSchoolStudent = eduStatus === 'School / Pre-university';

  const missingRecommendations: MissingPassportRecommendation[] = [];

  // 1. Education Section
  const eduChecks: { label: string; filled: boolean }[] = [
    {
      label: 'Education status',
      filled: Boolean(profile.educationStatus),
    },
    {
      label: 'Current qualification / degree',
      filled: Boolean(profile.degree && profile.degree.trim()),
    },
    {
      label: 'Academic stage / year',
      filled: Boolean(profile.academicStage),
    },
    {
      label: 'Graduation year',
      filled: Boolean(
        profile.graduationYear &&
          profile.graduationYear >= 2015 &&
          profile.graduationYear <= 2033
      ),
    },
    {
      label: 'Institution name',
      filled: Boolean(profile.institution && profile.institution.trim()),
    },
  ];

  if (!isSchoolStudent) {
    eduChecks.push({
      label: 'Stream / specialization',
      filled: Boolean(profile.branch && profile.branch.trim()),
    });
  }

  const eduCompleted = eduChecks.filter((c) => c.filled).length;
  const eduTotal = eduChecks.length;
  const eduPct = Math.round((eduCompleted / eduTotal) * 100);
  const eduMissingOptional: string[] = [];

  if (!profile.institution || !profile.institution.trim()) {
    eduMissingOptional.push('Institution / university name');
    missingRecommendations.push({
      id: 'rec-institution',
      sectionId: 'education',
      fieldLabel: 'Institution Name',
      whyItHelps:
        'Helps surface institute-eligible research internships and national academic cohorts.',
    });
  }
  if (!profile.academicScore || !profile.academicScore.trim()) {
    eduMissingOptional.push('Academic score / CGPA (optional)');
    missingRecommendations.push({
      id: 'rec-score',
      sectionId: 'education',
      fieldLabel: 'Academic Score / CGPA (Optional)',
      whyItHelps:
        'Allows MaukaLoop to check minimum CGPA / percentage cutoffs on scholarships and research fellowships.',
    });
  }

  // 2. Skills & Experience Section
  const allSkillsCount =
    (profile.skills?.length || 0) +
    (profile.programmingLanguages?.length || 0) +
    (profile.toolsAndTechnologies?.length || 0);

  const skillsChecks: { label: string; filled: boolean }[] = [
    {
      label: 'Technical / domain skills',
      filled: allSkillsCount > 0,
    },
    {
      label: 'Areas of interest',
      filled: Boolean(
        profile.areasOfInterest && profile.areasOfInterest.length > 0
      ),
    },
    {
      label: 'Prior experience level',
      filled: typeof profile.experienceMonths === 'number' && profile.experienceMonths >= 0,
    },
  ];

  const skillsCompleted = skillsChecks.filter((c) => c.filled).length;
  const skillsTotal = skillsChecks.length;
  const skillsPct = Math.round((skillsCompleted / skillsTotal) * 100);
  const skillsMissingOptional: string[] = [];

  if (allSkillsCount === 0) {
    skillsMissingOptional.push('Technical or domain skills');
    missingRecommendations.push({
      id: 'rec-skills',
      sectionId: 'skills',
      fieldLabel: 'Technical & Domain Skills',
      whyItHelps:
        'Matches your profile against required programming stacks and domain requirements.',
    });
  }
  if (!profile.skillsToLearn || profile.skillsToLearn.length === 0) {
    skillsMissingOptional.push('Skills you want to learn (optional)');
  }
  if (!profile.githubUrl && !profile.portfolioUrl) {
    skillsMissingOptional.push('GitHub or portfolio link (optional)');
  }
  if (!profile.qualifiedExams || profile.qualifiedExams.length === 0) {
    skillsMissingOptional.push('Qualified national exams like GATE / NQT (if applicable)');
    missingRecommendations.push({
      id: 'rec-exams',
      sectionId: 'skills',
      fieldLabel: 'Exam Passport Qualifications (Optional)',
      whyItHelps:
        'Helps compare self-reported GATE, CSIR-NET, UGC-NET, and NQT details against published exam requirements.',
    });
  }

  // 3. Goals & Interests Section
  const goalsChecks: { label: string; filled: boolean }[] = [
    {
      label: 'Opportunity types of interest',
      filled: Boolean(
        (profile.opportunityTypesOfInterest &&
          profile.opportunityTypesOfInterest.length > 0) ||
          (profile.interests && profile.interests.length > 0)
      ),
    },
    {
      label: 'Preferred industries or domains',
      filled: Boolean(
        profile.preferredIndustries && profile.preferredIndustries.length > 0
      ),
    },
    {
      label: 'Preferred roles',
      filled: Boolean(
        profile.preferredRoles && profile.preferredRoles.length > 0
      ),
    },
  ];

  const goalsCompleted = goalsChecks.filter((c) => c.filled).length;
  const goalsTotal = goalsChecks.length;
  const goalsPct = Math.round((goalsCompleted / goalsTotal) * 100);
  const goalsMissingOptional: string[] = [];

  if (!profile.careerGoals || !profile.careerGoals.trim()) {
    goalsMissingOptional.push('Short career goal note (optional)');
  }

  // 4. Preferences Section
  const prefChecks: { label: string; filled: boolean }[] = [
    {
      label: 'Remote / hybrid / on-site work mode',
      filled: Boolean(
        profile.preferredWorkModes && profile.preferredWorkModes.length > 0
      ),
    },
    {
      label: 'Preferred locations',
      filled: Boolean(
        profile.preferredLocations && profile.preferredLocations.length > 0
      ),
    },
    {
      label: 'Deadline reminder cadence',
      filled: Boolean(profile.digestFrequency),
    },
  ];

  const prefCompleted = prefChecks.filter((c) => c.filled).length;
  const prefTotal = prefChecks.length;
  const prefPct = Math.round((prefCompleted / prefTotal) * 100);
  const prefMissingOptional: string[] = [];

  if (
    !profile.preferredLocations ||
    profile.preferredLocations.length === 0
  ) {
    prefMissingOptional.push('Preferred cities / locations');
    missingRecommendations.push({
      id: 'rec-locations',
      sectionId: 'preferences',
      fieldLabel: 'Preferred Opportunity Locations',
      whyItHelps:
        'Helps highlight regional research labs, hybrid internships, and remote-first programs.',
    });
  }

  const totalCompleted =
    eduCompleted + skillsCompleted + goalsCompleted + prefCompleted;
  const totalApplicable = eduTotal + skillsTotal + goalsTotal + prefTotal;
  const overallPercentage = Math.round(
    (totalCompleted / Math.max(1, totalApplicable)) * 100
  );

  const toStatus = (pct: number): 'complete' | 'partial' | 'empty' =>
    pct === 100 ? 'complete' : pct > 0 ? 'partial' : 'empty';

  return {
    overallPercentage,
    calculationExplanation: `Calculated across ${totalApplicable} core profile attributes (${totalCompleted} of ${totalApplicable} completed). Optional sensitive fields and non-applicable conditional fields never reduce your score.`,
    sections: {
      education: {
        id: 'education',
        title: 'Education & Academic Timeline',
        status: toStatus(eduPct),
        percentage: eduPct,
        completedCount: eduCompleted,
        applicableCount: eduTotal,
        summaryLine: `${profile.degree || 'Qualification not set'}${
          profile.branch ? ` · ${profile.branch}` : ''
        } · Class of ${profile.graduationYear || 'Year not set'}`,
        missingOptionalItems: eduMissingOptional,
      },
      skills: {
        id: 'skills',
        title: 'Skills, Tools & Experience',
        status: toStatus(skillsPct),
        percentage: skillsPct,
        completedCount: skillsCompleted,
        applicableCount: skillsTotal,
        summaryLine: `${profile.skills.length} skill(s) · ${profile.experienceMonths} mo experience`,
        missingOptionalItems: skillsMissingOptional,
      },
      goals: {
        id: 'goals',
        title: 'Career Goals & Opportunity Interests',
        status: toStatus(goalsPct),
        percentage: goalsPct,
        completedCount: goalsCompleted,
        applicableCount: goalsTotal,
        summaryLine: `${
          profile.opportunityTypesOfInterest?.length || profile.interests.length
        } opportunity track(s) selected`,
        missingOptionalItems: goalsMissingOptional,
      },
      preferences: {
        id: 'preferences',
        title: 'Preferences & Eligibility Details',
        status: toStatus(prefPct),
        percentage: prefPct,
        completedCount: prefCompleted,
        applicableCount: prefTotal,
        summaryLine: `${
          profile.preferredWorkModes.join(', ') || 'All modes'
        } · ${profile.digestFrequency} reminders`,
        missingOptionalItems: prefMissingOptional,
      },
    },
    missingRecommendations,
  };
}

/**
 * Evaluates all active public opportunities against the user's Passport and returns
 * counts across the 4 canonical Passport eligibility states.
 */
export function summarizePassportCatalogImpact(
  opportunities: OpportunityRecord[],
  profile: StudentProfile
): {
  likelyEligibleCount: number;
  moreInfoNeededCount: number;
  potentialMismatchCount: number;
  notEvaluatedCount: number;
  byState: Record<PassportEligibilityState, OpportunityRecord[]>;
} {
  const byState: Record<PassportEligibilityState, OpportunityRecord[]> = {
    'Likely eligible': [],
    'More information needed': [],
    'Potential mismatch': [],
    'Not evaluated': [],
  };

  for (const opp of opportunities) {
    if (opp.status !== 'published' || opp.isDemoData) continue;
    const res = evaluateEligibility(opp, profile);
    const state: PassportEligibilityState =
      res.passportState ||
      (res.status === 'Eligible'
        ? 'Likely eligible'
        : res.status === 'Not eligible'
        ? 'Potential mismatch'
        : 'More information needed');
    byState[state].push(opp);
  }

  return {
    likelyEligibleCount: byState['Likely eligible'].length,
    moreInfoNeededCount: byState['More information needed'].length,
    potentialMismatchCount: byState['Potential mismatch'].length,
    notEvaluatedCount: byState['Not evaluated'].length,
    byState,
  };
}

/**
 * Maps an EducationStatusOption + semester/year to a canonical AcademicStage
 * so existing discovery filters and evaluateEligibility stay in sync.
 */
export function deriveAcademicStageFromEducation(
  educationStatus: EducationStatusOption,
  currentStage: AcademicStage
): AcademicStage {
  if (educationStatus === 'Graduated / Alumni') {
    if (
      currentStage === 'Recent Graduate' ||
      currentStage === 'Early Career (0-3 Yrs)'
    ) {
      return currentStage;
    }
    return 'Recent Graduate';
  }
  if (educationStatus === 'School / Pre-university') {
    return 'First Year';
  }
  return currentStage;
}

export * from '@/lib/passport/eligibility-recommendation-engine';

