import { EXACT_DEGREE_OPTIONS } from './passport/degree-qualifications';
import {
  evaluateHardOpportunityEligibility,
  type CanonicalEligibilityOutcome,
  type CompositeEligibilityRuleGroup,
  type ExplainableRequirementEvaluation,
  type MissingPassportInformationItem,
} from '@/lib/passport/eligibility-recommendation-engine';

export type OpportunityCategory =
  | 'Internships'
  | 'Jobs'
  | 'Government'
  | 'Exam-based recruitment'
  | 'Hackathons'
  | 'Competitions'
  | 'Scholarships'
  | 'Fellowships'
  | 'Open source'
  | 'Student programs'
  | 'Virtual experiences'
  | 'Research'
  | 'Apprenticeships';

export type AcademicStage =
  | 'First Year'
  | 'Second Year'
  | 'Third Year'
  | 'Final Year'
  | 'Recent Graduate'
  | 'Early Career (0-3 Yrs)';

export type WorkMode = 'Remote' | 'Hybrid' | 'On-site';

export type DeadlineType =
  | 'Officially announced'
  | 'Historically estimated'
  | 'Rolling applications'
  | 'Deadline unspecified'
  | 'Upcoming'
  | 'Unknown availability'
  | 'Extended'
  | 'Closed';

export type OpportunityAvailabilityStatus =
  | 'official_fixed_deadline'
  | 'exact_official_closing_timestamp'
  | 'explicit_rolling'
  | 'open_deadline_unspecified'
  | 'upcoming_window'
  | 'closed_window'
  | 'unknown_availability';

export type ApplicationCycleType =
  | 'fresh_and_renewal'
  | 'fresh_only'
  | 'renewal_only'
  | 'unknown';

export type SourceCategory =
  | 'Official source'
  | 'Authorized partner source'
  | 'Trusted third-party source'
  | 'Community submission';

export type ApplicationStage =
  | 'Saved'
  | 'Interested'
  | 'Preparing'
  | 'Applied'
  | 'Assessment'
  | 'Interview'
  | 'Selected'
  | 'Rejected'
  | 'Withdrawn';

export type ReportReason =
  | 'Expired opportunity'
  | 'Broken link'
  | 'Wrong deadline'
  | 'Incorrect eligibility'
  | 'Incorrect compensation'
  | 'Duplicate listing'
  | 'Suspicious organization'
  | 'Misleading description';

export type ExperienceRequirementStatus =
  | 'zero_experience_explicit'
  | 'explicit_range'
  | 'unknown';

export interface OpportunityRecord {
  genderRestriction?: 'female'|'male';
  id: string;
  title: string;
  organization: string;
  category: OpportunityCategory;
  classification: string;
  summary: string;
  location: string;
  workMode: WorkMode;
  workModeUnspecified?: boolean;
  compensation: string;
  compensationType: 'Stipend' | 'Salary' | 'Grant / Scholarship' | 'Prize Pool' | 'Unpaid / Academic';
  deadline: string; // YYYY-MM-DD, 'Rolling', 'Unspecified', 'Upcoming', or 'Closed'
  /** Optional exact official closing timestamp (ISO-8601 with offset, e.g. 2026-12-15T17:00:00+05:30). Never extended to midnight. */
  deadlineExactAt?: string;
  deadlineType: DeadlineType;
  /** Explicit availability classification separating fixed deadlines, explicit rolling, open-unspecified, upcoming, closed, and unknown. */
  availabilityStatus?: OpportunityAvailabilityStatus;
  /** Distinguishes fresh vs renewal-only application windows (e.g. government scholarship cycles). */
  applicationCycleType?: ApplicationCycleType;
  /** Recorded conflicting official source evidence holding the opportunity from auto-approval. */
  sourceEvidenceConflict?: string;
  /** Deterministic SHA-256 fingerprint of critical opportunity & evidence fields used to invalidate stale approval manifests. */
  evidenceFingerprint?: string;
  /** ISO-8601 timestamp of the most recent automated live evidence revalidation. */
  lastRevalidatedAt?: string;
  eligibleStages: AcademicStage[];
  eligibleDegrees: string[];
  eligibleBatches: number[];
  /** Null when experience requirements are unknown/omitted or only a minimum is specified. Never use 0 to mean unknown. */
  maxExperienceMonths: number | null;
  /** Explicitly distinguishes confirmed zero-experience eligibility from explicit ranges and unknown requirements. */
  experienceRequirementStatus?: ExperienceRequirementStatus;
  internshipAlternative?: string;
  hiringEmail?: string;
  noticeExcerpt?: string;
  experiencePreferred?: boolean;
  workConditions?: string[];
  /** Explicit list of eligibility fields omitted or unverified in the official notice (e.g., ['experience', 'degrees', 'batches', 'stages']). */
  unknownEligibilityFields?: string[];
  requiredSkills: string[];
  requiredExam: string; // 'None' or 'GATE', 'TCS NQT', etc.
  officialUrl: string;
  sourceType: SourceCategory;
  sourceName: string;
  lastChecked: string;
  status: 'published' | 'pending_review' | 'expired';
  createdBy: string;
  // Extended UI details (derived or static metadata)
  selectionProcess?: string;
  requiredDocuments?: string[];
  ppoAvailable?: boolean;
  firstYearFriendly?: boolean;
  discoveryDelayHours?: number;
  // Extended Provenance, Lifecycle & Ingestion Governance Metadata (Prompt 7)
  slug?: string;
  canonicalUrl?: string;
  applicationUrl?: string;
  openingDate?: string;
  assessmentDate?: string;
  applicationFee?: string;
  applicationInstructions?: string;
  importantDates?: string;
  firstDiscoveredAt?: string;
  lastContentChangeAt?: string;
  lastVerifiedAt?: string;
  primarySourceId?: string;
  verificationStatus?: 'officially_verified' | 'verified_third_party' | 'needs_review' | 'community_unverified' | 'rejected';
  verificationMethod?: string;
  verifiedBy?: string;
  verificationNotes?: string;
  supportingEvidence?: string;
  lifecycleState?:
    | 'discovered'
    | 'extracted'
    | 'needs_review'
    | 'verified'
    | 'published'
    | 'changes_detected'
    | 'temporarily_unavailable'
    | 'closed'
    | 'expired'
    | 'rejected'
    | 'archived';
  alternateSources?: {
    sourceId: string;
    sourceName: string;
    sourceUrl: string;
    sourceType: SourceCategory;
    discoveredAt: string;
  }[];
  materialChangePending?: {
    summary: string;
    detectedAt: string;
    severity: 'Critical' | 'Important' | 'Informational';
  } | null;
  staleVerificationWarning?: string | null;
  isDemoData?: boolean;
  quarantinedForReview?: boolean;
  quarantineReason?: string;
  revisionCount?: number;
  // Optional structured academic score threshold for eligibility engine (Prompt 11)
  minCgpa?: number;
  minPercentage?: number;
  // Extended Hard Eligibility & Recommendation Engine Fields (Prompt 24)
  eligibleBranches?: string[];
  graduationYearRange?: {
    minYear?: number;
    maxYear?: number;
  };
  minExperienceMonths?: number;
  preferredSkills?: string[];
  skillsAreMandatory?: boolean;
  scoreConversionRule?: {
    cgpaToPercentageMultiplier: number;
    ruleSource: string;
  };
  noActiveBacklogsRequired?: boolean;
  maxAllowedBacklogs?: number;
  minAge?: number;
  maxAge?: number;
  nationalityRestrictions?: string[];
  compositeEligibilityRules?: CompositeEligibilityRuleGroup[];
  ambiguousEligibilityNote?: string;
}

export type EducationStatusOption =
  | 'School / Pre-university'
  | 'Undergraduate'
  | 'Postgraduate'
  | 'Graduated / Alumni';

export type AcademicScoreTypeOption =
  | 'CGPA (10-point)'
  | 'GPA (4-point)'
  | 'Percentage (%)'
  | 'Other'
  | 'Not provided';

export type PassportEligibilityState =
  | 'Likely eligible'
  | 'Potential mismatch'
  | 'More information needed'
  | 'Not evaluated';

export interface ExamQualificationRecord {
  month?: string;
  exam: string;
  score?: string;
  paper?: string;
  year?: string;
  validity?: string;
}

export interface StudentProfile {
  dateOfBirth?: string;
  uid: string;
  displayName: string;
  email: string;
  academicStage: AcademicStage;
  degree: string;
  branch: string;
  institution: string;
  graduationYear: number;
  experienceMonths: number;
  skills: string[];
  interests: OpportunityCategory[];
  preferredLocations: string[];
  preferredWorkModes: WorkMode[];
  qualifiedExams: string[];
  examQualifications?: ExamQualificationRecord[];
  digestFrequency: 'Daily' | 'Weekly' | 'Closing Soon Only' | 'Paused';
  quietHours: string;
  followedPrograms: string[];
  hiddenOpportunityIds: string[];
  onboardingCompleted: boolean;
  // Extended Student Onboarding & Eligibility Passport Fields (Prompt 11)
  educationStatus?: EducationStatusOption;
  highestQualification?: string;
  courseName?: string;
  currentSemester?: string;
  academicScore?: string;
  academicScoreType?: AcademicScoreTypeOption;
  academicAchievements?: string;
  nonTechnicalSkills?: string[];
  programmingLanguages?: string[];
  toolsAndTechnologies?: string[];
  areasOfInterest?: string[];
  skillsToLearn?: string[];
  portfolioUrl?: string;
  githubUrl?: string;
  linkedInUrl?: string;
  experienceSummary?: string;
  certifications?: string[];
  opportunityTypesOfInterest?: string[];
  preferredIndustries?: string[];
  preferredRoles?: string[];
  careerGoals?: string;
  willingToRelocate?:
    | 'Yes, open to relocate'
    | 'Prefer home city / remote'
    | 'Flexible for funded roles'
    | 'Not specified';
  graduationTimeline?: string;
  experienceLevel?:
    | 'Student / No formal experience'
    | '1+ Academic / Open-source projects'
    | 'Prior internship completed'
    | 'Early career (0-2 years)';
  deadlineReminderPreferences?: string[];
  nationalityEligibility?:
    | 'Indian Citizen / Domestic Applicant'
    | 'NRI / OCI'
    | 'International Student'
    | 'Not provided';
  ageRangeEligibility?:
    | 'Under 18'
    | '18–24 years'
    | '25–28 years'
    | '29+ years'
    | 'Not provided';
  genderEligibility?:
    | 'Male'
    | 'Not provided'
    | 'Female / Women-in-STEM eligible'
    | 'All / General'
    | 'Prefer not to say';
  incomeBracketEligibility?:
    | 'Not provided'
    | 'Under ₹2.5L / year'
    | 'Under ₹5L / year'
    | 'Under ₹8L / year'
    | 'Above ₹8L / year';
  lastUpdatedAt?: string;
  onboardingDismissedAt?: string;
  // Extended Settings, Visibility, Notification & Regional Fields (Prompt 15)
  headline?: string;
  homeState?: string;
  country?: string;
  timezone?: string;
  dateFormat?: 'DD MMM YYYY' | 'YYYY-MM-DD' | 'MM/DD/YYYY';
  timeFormat?: '12h' | '24h';
  quietHoursEnabled?: boolean;
  quietHoursStart?: string; // HH:mm (24h)
  quietHoursEnd?: string; // HH:mm (24h)
  browserAlertsState?: 'enabled' | 'paused' | 'disabled';
  notificationCategories?: {
    applicationDeadlines: boolean;
    applicationFollowUps: boolean;
    assessmentPrep: boolean;
    interviewPrep: boolean;
    personalReminders: boolean;
    opportunityUpdates: boolean;
  };
  profileVisibility?: 'private' | 'public_preview';
  publicProfileFields?: {
    showAvatar: boolean;
    showDisplayName: boolean;
    showHeadline: boolean;
    showEducation: boolean;
    showSkills: boolean;
    showProjectsAndExperience: boolean;
    showCertifications: boolean;
    showAchievements: boolean;
    showProfessionalLinks: boolean;
    showCareerGoals: boolean;
  };
  // Extended Hard Eligibility Passport Fields (Prompt 24)
  activeBacklogsCount?: number;
  ageYears?: number;
}

export interface TrackedApplication {
  /** Explicit private feedback; null means no current non-application reason. */
  notAppliedReason?: import('@/lib/tracker/application-feedback').NotAppliedReason | null;
  id: string;
  userId: string;
  opportunityId: string;
  opportunityTitle: string;
  organization: string;
  category: string;
  deadline: string;
  officialUrl: string;
  stage: ApplicationStage;
  notes: string;
  reminderDate: string;
  updatedAt?: string;
  // Extended Application Tracker & Saved Opportunities Metadata (Prompt 14)
  savedAt?: string;
  appliedAt?: string;
  nextFollowUpDate?: string;
  interviewOrAssessmentDate?: string;
  referenceId?: string;
  isSavedBookmark?: boolean;
  history?: {
    id: string;
    type:
      | 'saved'
      | 'stage_updated'
      | 'submitted'
      | 'reminder_added'
      | 'followup_completed'
      | 'notes_updated';
    label: string;
    fromStage?: ApplicationStage;
    toStage?: ApplicationStage;
    timestamp: string;
  }[];
  lastClientModifiedMs?: number;
}

export interface IssueReportRecord {
  id: string;
  reporterId: string;
  opportunityId: string;
  opportunityTitle: string;
  reason: ReportReason;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolutionNotes: string;
  createdAt?: string;
}

export interface EligibilityAssessment {
  status: 'Eligible' | 'Potential match / Needs confirmation' | 'Not eligible';
  passportState?: PassportEligibilityState;
  outcome?: CanonicalEligibilityOutcome;
  reasons: {
    criterion: string;
    passed: 'yes' | 'confirm' | 'no';
    explanation: string;
    fieldKey?:
      | 'academicStage'
      | 'graduationYear'
      | 'degree'
      | 'branch'
      | 'academicScore'
      | 'skills'
      | 'qualifiedExams'
      | 'experienceMonths';
  }[];
  headlineReason: string;
  requirementEvaluations?: ExplainableRequirementEvaluation[];
  missingInformationItems?: MissingPassportInformationItem[];
  profileVersionHash?: string;
  opportunityVersionHash?: string;
}

export const OPPORTUNITY_CATEGORIES: OpportunityCategory[] = [
  'Internships',
  'Jobs',
  'Government',
  'Exam-based recruitment',
  'Hackathons',
  'Competitions',
  'Scholarships',
  'Fellowships',
  'Open source',
  'Student programs',
  'Virtual experiences',
  'Research',
  'Apprenticeships',
];

export const ACADEMIC_STAGES: AcademicStage[] = [
  'First Year',
  'Second Year',
  'Third Year',
  'Final Year',
  'Recent Graduate',
  'Early Career (0-3 Yrs)',
];

export const DEGREE_OPTIONS = [...EXACT_DEGREE_OPTIONS];

export const EXAM_OPTIONS = [
  'GATE',
  'TCS NQT',
  'JEE Advanced',
  'CAT',
  'UGC NET / CSIR NET',
];

export const APPLICATION_STAGES: ApplicationStage[] = [
  'Saved',
  'Interested',
  'Preparing',
  'Applied',
  'Assessment',
  'Interview',
  'Selected',
  'Rejected',
  'Withdrawn',
];

export const REPORT_REASONS: ReportReason[] = [
  'Expired opportunity',
  'Broken link',
  'Wrong deadline',
  'Incorrect eligibility',
  'Incorrect compensation',
  'Duplicate listing',
  'Suspicious organization',
  'Misleading description',
];

export const DEFAULT_STUDENT_PROFILE: StudentProfile = {
  uid: 'guest',
  displayName: 'Aarav Sharma',
  email: 'student@campus.ac.in',
  academicStage: 'Third Year',
  degree: 'B.Tech / B.E.',
  branch: 'Computer Science & Engineering',
  institution: 'National Institute of Technology (NIT)',
  graduationYear: 2027,
  experienceMonths: 0,
  skills: ['TypeScript', 'Python', 'React', 'Data Structures', 'SQL', 'Git'],
  interests: ['Internships', 'Open source', 'Hackathons', 'Jobs', 'Scholarships'],
  preferredLocations: ['Bengaluru', 'Hyderabad', 'Pune', 'Remote'],
  preferredWorkModes: ['Remote', 'Hybrid', 'On-site'],
  qualifiedExams: [],
  digestFrequency: 'Daily',
  quietHours: '22:00 - 08:00 IST',
  followedPrograms: ['cycle-gsoc', 'cycle-sih', 'cycle-reliance-ug'],
  hiddenOpportunityIds: [],
  onboardingCompleted: true,
};

// Account and guest state must never inherit the example used by legacy fixtures.
export const EMPTY_STUDENT_PROFILE: StudentProfile = {
  uid: 'guest', displayName: '', email: '', academicStage: '' as AcademicStage,
  degree: '', branch: '', institution: '', graduationYear: 0, experienceMonths: 0,
  skills: [], interests: [], preferredLocations: [], preferredWorkModes: [],
  qualifiedExams: [], digestFrequency: 'Paused', quietHours: '',
  followedPrograms: [], hiddenOpportunityIds: [], onboardingCompleted: false,
};

// Recognize only the old seed. Preserve account identity, activity and custom fields.
export function withoutDemoPassport(p: StudentProfile): StudentProfile {
  const seed = DEFAULT_STUDENT_PROFILE;
  if (!(['degree','branch','academicStage','institution','graduationYear','skills',
    'interests','preferredLocations','preferredWorkModes','experienceMonths'] as const)
    .every(key => JSON.stringify(p[key]) === JSON.stringify(seed[key]))) return p;
  const clean = {...p, degree:'', branch:'', academicStage:EMPTY_STUDENT_PROFILE.academicStage,
    institution:'', graduationYear:0, skills:[], interests:[], preferredLocations:[],
    preferredWorkModes:[], onboardingCompleted:false};
  if (clean.displayName === seed.displayName && clean.email === seed.email) {
    clean.displayName = '';
    clean.email = '';
  }
  if (clean.educationStatus === 'Undergraduate') delete clean.educationStatus;
  if (JSON.stringify(clean.programmingLanguages) === JSON.stringify(['TypeScript', 'Python', 'SQL'])) clean.programmingLanguages = [];
  if (JSON.stringify(clean.toolsAndTechnologies) === JSON.stringify(['React', 'Git'])) clean.toolsAndTechnologies = [];
  if (clean.courseName === seed.degree) clean.courseName = '';
  if (clean.currentSemester === seed.academicStage) clean.currentSemester = '';
  if (
    JSON.stringify(clean.opportunityTypesOfInterest) ===
    JSON.stringify(['Internships', 'Scholarships', 'Hackathons', 'Research opportunities'])
  ) {
    clean.opportunityTypesOfInterest = [];
  }
  if (
    JSON.stringify(clean.preferredRoles) ===
    JSON.stringify(['Software Engineering Intern', 'Research Intern / Fellow'])
  ) {
    clean.preferredRoles = [];
  }
  if (p.digestFrequency === seed.digestFrequency && p.quietHours === seed.quietHours) {
    clean.digestFrequency = 'Paused';
    clean.quietHours = '';
  }
  if (JSON.stringify(p.followedPrograms) === JSON.stringify(seed.followedPrograms)) clean.followedPrograms = [];
  return clean;
}

export function omitUnsetEducation(p: Partial<StudentProfile>) {
  if (!p.academicStage) delete p.academicStage;
  if (!p.graduationYear) delete p.graduationYear;
}

export const INITIAL_OPPORTUNITIES: OpportunityRecord[] = [
  {
    id: 'opp-razorpay-winter-2027',
    title: 'Product Engineering Winter Internship (2027 Batch)',
    organization: 'Razorpay',
    category: 'Internships',
    classification: 'Internship',
    summary:
      'Six-month winter engineering internship working on high-throughput payment primitives, merchant checkout systems, and distributed ledger services in Bengaluru.',
    location: 'Bengaluru, Karnataka',
    workMode: 'Hybrid',
    compensation: 'INR 65,000 / month + PPO Pathway',
    compensationType: 'Stipend',
    deadline: '2026-11-12',
    deadlineType: 'Officially announced',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / MCA', 'M.Sc / Integrated Dual Degree'],
    eligibleBatches: [2027],
    maxExperienceMonths: 6,
    requiredSkills: ['Data Structures', 'TypeScript', 'Go', 'SQL', 'System Design'],
    requiredExam: 'None',
    officialUrl: 'https://razorpay.com/jobs/',
    sourceType: 'Official source',
    sourceName: 'Razorpay Careers Portal',
    lastChecked: '2026-11-01 09:40 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Online Coding Assessment -> Low-Level Design Round -> Engineering Manager Hiring Bar',
    requiredDocuments: ['Updated 1-Page Resume', 'GitHub Profile Link', 'Latest Semester Transcript'],
    ppoAvailable: true,
    firstYearFriendly: false,
    discoveryDelayHours: 1.5,
  },
  {
    id: 'opp-isro-nrsc-2026',
    title: 'ISRO NRSC Student Research & Remote Sensing Project Internship',
    organization: 'Indian Space Research Organisation (NRSC)',
    category: 'Government',
    classification: 'Research program',
    summary:
      'Official research training and dissertation internship at National Remote Sensing Centre (NRSC), Hyderabad for undergraduate and postgraduate STEM students across India.',
    location: 'Hyderabad, Telangana',
    workMode: 'On-site',
    compensation: 'Government Certificate + Campus Access (Unpaid Academic)',
    compensationType: 'Unpaid / Academic',
    deadline: '2026-11-15',
    deadlineType: 'Officially announced',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / MCA', 'M.Sc / Integrated Dual Degree'],
    eligibleBatches: [2026, 2027],
    maxExperienceMonths: 12,
    requiredSkills: ['Python', 'Machine Learning', 'Geospatial Analysis', 'C++'],
    requiredExam: 'None',
    officialUrl: 'https://www.nrsc.gov.in/',
    sourceType: 'Official source',
    sourceName: 'ISRO NRSC Student Outreach Portal',
    lastChecked: '2026-11-01 08:15 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Academic Merit Screening (Min 65% / 6.84 CGPA) -> Head of Department Endorsement',
    requiredDocuments: ['Bonafide NOC from College Principal/HoD', 'All Marksheets from Class 10 onwards'],
    ppoAvailable: false,
    firstYearFriendly: false,
    discoveryDelayHours: 3.0,
    minCgpa: 6.84,
    minPercentage: 65,
  },
  {
    id: 'opp-reliance-scholar-2026',
    title: 'Reliance Foundation Undergraduate Scholarships 2026–27',
    organization: 'Reliance Foundation',
    category: 'Scholarships',
    classification: 'Scholarship',
    summary:
      'Merit-cum-means scholarship awarding up to 5,000 first-year undergraduate students across all streams in India with financial grant support and alumni mentorship.',
    location: 'Pan-India',
    workMode: 'Remote',
    compensation: 'Up to INR 2,00,000 over degree duration',
    compensationType: 'Grant / Scholarship',
    deadline: '2026-11-09',
    deadlineType: 'Officially announced',
    eligibleStages: ['First Year'],
    eligibleDegrees: [
      'B.Tech / B.E.',
      'B.Sc / BCA',
      'B.Com / BBA / MBA',
      'B.A. / Humanities',
      'M.Sc / Integrated Dual Degree',
    ],
    eligibleBatches: [2029, 2030],
    maxExperienceMonths: 0,
    requiredSkills: ['Aptitude', 'Academic Merit'],
    requiredExam: 'None',
    officialUrl: 'https://www.scholarships.reliancefoundation.org/',
    sourceType: 'Official source',
    sourceName: 'Reliance Foundation Scholarship Portal',
    lastChecked: '2026-11-01 10:05 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Online 60-minute Aptitude Test -> Socio-Economic & Academic Verification',
    requiredDocuments: ['Class 12 Marksheet', 'College Admission Proof', 'Household Income Certificate'],
    ppoAvailable: false,
    firstYearFriendly: true,
    discoveryDelayHours: 2.0,
  },
  {
    id: 'opp-gsoc-2027-prep',
    title: 'Google Summer of Code (GSoC) — Open Source Contributor Program',
    organization: 'Google Open Source',
    category: 'Open source',
    classification: 'Open-source contribution',
    summary:
      'Global program pairing university students and beginner open-source contributors with mentoring open-source organizations on 12-week technical software projects.',
    location: 'Remote (Global / India)',
    workMode: 'Remote',
    compensation: 'USD 1,500 – 3,300 (PPP Stipend)',
    compensationType: 'Stipend',
    deadline: '2026-12-18',
    deadlineType: 'Historically estimated',
    eligibleStages: ['First Year', 'Second Year', 'Third Year', 'Final Year', 'Recent Graduate'],
    eligibleDegrees: [
      'B.Tech / B.E.',
      'B.Sc / BCA',
      'M.Tech / MCA',
      'M.Sc / Integrated Dual Degree',
      'B.Com / BBA / MBA',
      'B.A. / Humanities',
      'PhD / Doctoral',
    ],
    eligibleBatches: [2026, 2027, 2028, 2029, 2030],
    maxExperienceMonths: 24,
    requiredSkills: ['Git', 'Python', 'TypeScript', 'Rust', 'C++'],
    requiredExam: 'None',
    officialUrl: 'https://summerofcode.withgoogle.com/',
    sourceType: 'Official source',
    sourceName: 'Google Open Source Blog & GSoC Portal',
    lastChecked: '2026-11-01 07:30 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Early PR Contributions to Mentoring Orgs -> Technical Project Proposal Review',
    requiredDocuments: ['Technical Architecture Proposal PDF', 'Public GitHub / GitLab Contribution History'],
    ppoAvailable: false,
    firstYearFriendly: true,
    discoveryDelayHours: 1.0,
  },
  {
    id: 'opp-tcs-nqt-prime-2027',
    title: 'TCS National Qualifier Test (NQT) — Prime & Digital Cadre Hiring',
    organization: 'Tata Consultancy Services (TCS)',
    category: 'Exam-based recruitment',
    classification: 'Employment',
    summary:
      'Pan-India integrated national recruitment test for engineering graduates offering Digital (7.0 LPA) and Prime (9.0–11.5 LPA) software engineering roles.',
    location: 'Bengaluru / Mumbai / Hyderabad / Chennai / Pune',
    workMode: 'On-site',
    compensation: 'INR 7,00,000 – 11,50,000 / year',
    compensationType: 'Salary',
    deadline: '2026-11-20',
    deadlineType: 'Officially announced',
    eligibleStages: ['Final Year', 'Recent Graduate'],
    eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / MCA', 'M.Sc / Integrated Dual Degree'],
    eligibleBatches: [2026, 2027],
    maxExperienceMonths: 24,
    requiredSkills: ['Data Structures', 'Java', 'Python', 'C++', 'SQL'],
    requiredExam: 'None',
    officialUrl: 'https://onestep.tcs.com/',
    sourceType: 'Official source',
    sourceName: 'TCS NextStep Portal',
    lastChecked: '2026-11-01 09:10 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Foundation + Advanced Coding NQT Exam -> Technical + Managerial + HR Interview',
    requiredDocuments: ['TCS NextStep Reference ID', 'Academic Transcripts (Min 60% throughout)'],
    ppoAvailable: false,
    firstYearFriendly: false,
    discoveryDelayHours: 2.5,
  },
  {
    id: 'opp-flipkart-grid-2026',
    title: 'Flipkart GRiD — National Software Development & Robotics Challenge',
    organization: 'Flipkart',
    category: 'Hackathons',
    classification: 'Hackathon',
    summary:
      'Flagship engineering campus hackathon solving real-world e-commerce scale, supply chain automation, and generative catalog challenges with direct PPIs for top teams.',
    location: 'Remote + Bengaluru Finale',
    workMode: 'Remote',
    compensation: 'INR 6,00,000 Prize Pool + Pre-Placement Interviews',
    compensationType: 'Prize Pool',
    deadline: '2026-11-18',
    deadlineType: 'Officially announced',
    eligibleStages: ['First Year', 'Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / MCA', 'M.Sc / Integrated Dual Degree'],
    eligibleBatches: [2027, 2028, 2029, 2030],
    maxExperienceMonths: 6,
    requiredSkills: ['React', 'Node.js', 'Python', 'Data Structures', 'Machine Learning'],
    requiredExam: 'None',
    officialUrl: 'https://www.flipkartcareers.com/',
    sourceType: 'Authorized partner source',
    sourceName: 'Flipkart Campus Relations & Unstop Official Page',
    lastChecked: '2026-11-01 10:20 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Level 1 E-Commerce Tech Quiz -> Level 2 Prototype Submission -> National Finale Demo',
    requiredDocuments: ['College ID Card for all 2-3 Team Members', 'GitHub Repository & Architecture Deck'],
    ppoAvailable: true,
    firstYearFriendly: true,
    discoveryDelayHours: 1.8,
  },
  {
    id: 'opp-drdo-jrf-2026',
    title: 'DRDO Junior Research Fellowship (JRF) — Computer Science & Electronics',
    organization: 'Defence Research and Development Organisation (DRDO)',
    category: 'Fellowships',
    classification: 'Fellowship',
    summary:
      'Two-year funded defence research fellowship working on autonomous systems, embedded signal processing, and secure communications with opportunity to convert to SRF.',
    location: 'Pune, Maharashtra',
    workMode: 'On-site',
    compensation: 'INR 37,000 / month + 27% HRA',
    compensationType: 'Stipend',
    deadline: '2026-11-24',
    deadlineType: 'Officially announced',
    eligibleStages: ['Final Year', 'Recent Graduate', 'Early Career (0-3 Yrs)'],
    eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / MCA'],
    eligibleBatches: [2024, 2025, 2026, 2027],
    maxExperienceMonths: 36,
    requiredSkills: ['C++', 'Python', 'Embedded Systems', 'Algorithms'],
    requiredExam: 'GATE',
    officialUrl: 'https://www.drdo.gov.in/drdo/whats-new',
    sourceType: 'Official source',
    sourceName: 'DRDO Recruitment & Assessment Centre (RAC)',
    lastChecked: '2026-11-01 06:50 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Valid GATE Score Shortlisting -> Technical Interview Panel at DRDO Lab',
    requiredDocuments: ['First Division Degree Certificate', 'Valid GATE Scorecard', 'Government ID'],
    ppoAvailable: false,
    firstYearFriendly: false,
    discoveryDelayHours: 4.0,
  },
  {
    id: 'opp-zoho-offcampus-2026',
    title: 'Off-Campus Software Developer Drive (Fresher & 0–2 Yrs)',
    organization: 'Zoho Corporation',
    category: 'Jobs',
    classification: 'Employment',
    summary:
      'Direct skill-based software engineering hiring with no minimum CGPA cutoff or branch restriction. Evaluates pure problem-solving and low-level system coding.',
    location: 'Chennai / Tenkasi / Coimbatore, Tamil Nadu',
    workMode: 'On-site',
    compensation: 'INR 8,40,000 – 12,00,000 / year',
    compensationType: 'Salary',
    deadline: '2026-11-14',
    deadlineType: 'Officially announced',
    eligibleStages: ['Final Year', 'Recent Graduate', 'Early Career (0-3 Yrs)'],
    eligibleDegrees: [
      'B.Tech / B.E.',
      'B.Sc / BCA',
      'M.Tech / MCA',
      'M.Sc / Integrated Dual Degree',
    ],
    eligibleBatches: [2024, 2025, 2026, 2027],
    maxExperienceMonths: 24,
    requiredSkills: ['C++', 'Java', 'Data Structures', 'Object-Oriented Design'],
    requiredExam: 'None',
    officialUrl: 'https://www.zoho.com/careers/',
    sourceType: 'Official source',
    sourceName: 'Zoho Careers Registration Page',
    lastChecked: '2026-11-01 09:55 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'C Aptitude & Pointers Round -> Algorithmic Coding -> Console Application Design Round',
    requiredDocuments: ['Resume', 'Government Photo ID'],
    ppoAvailable: false,
    firstYearFriendly: false,
    discoveryDelayHours: 1.2,
  },
  {
    id: 'opp-iitb-fossee-2026',
    title: 'IIT Bombay FOSSEE Semester-Long Open Source Fellowship',
    organization: 'IIT Bombay (Ministry of Education Project)',
    category: 'Research',
    classification: 'Research program',
    summary:
      'National academic open-source fellowship led by IIT Bombay faculty for students across all Indian colleges to build scientific computing, Python, Scilab, and CFD tools.',
    location: 'Remote (Evaluated by IIT Bombay)',
    workMode: 'Remote',
    compensation: 'Honorarium + Ministry of Education Certificate',
    compensationType: 'Grant / Scholarship',
    deadline: '2026-11-28',
    deadlineType: 'Rolling applications',
    eligibleStages: ['First Year', 'Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: [
      'B.Tech / B.E.',
      'B.Sc / BCA',
      'M.Tech / MCA',
      'M.Sc / Integrated Dual Degree',
    ],
    eligibleBatches: [2026, 2027, 2028, 2029, 2030],
    maxExperienceMonths: 12,
    requiredSkills: ['Python', 'Git', 'Linux', 'Scientific Computing'],
    requiredExam: 'None',
    officialUrl: 'https://fossee.in/fellowship',
    sourceType: 'Official source',
    sourceName: 'IIT Bombay FOSSEE Portal',
    lastChecked: '2026-11-01 08:45 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Complete Screening Task in Chosen Track -> Code Review by IIT Bombay Mentors',
    requiredDocuments: ['Completed Screening Task Repository', 'College ID Card'],
    ppoAvailable: false,
    firstYearFriendly: true,
    discoveryDelayHours: 2.2,
  },
  {
    id: 'opp-github-campus-experts-2027',
    title: 'GitHub Campus Experts — India Student Leadership Cohort',
    organization: 'GitHub Education',
    category: 'Student programs',
    classification: 'Student program',
    summary:
      'Six-week technical community training program equipping university students with mentorship, workshop funding, swag support, and travel grants to lead campus developer communities.',
    location: 'Remote (On-Campus Leadership)',
    workMode: 'Remote',
    compensation: 'Event Sponsorship Grants + Mentorship + Travel Support',
    compensationType: 'Grant / Scholarship',
    deadline: '2026-11-30',
    deadlineType: 'Officially announced',
    eligibleStages: ['First Year', 'Second Year', 'Third Year'],
    eligibleDegrees: [
      'B.Tech / B.E.',
      'B.Sc / BCA',
      'M.Sc / Integrated Dual Degree',
      'B.Com / BBA / MBA',
    ],
    eligibleBatches: [2028, 2029, 2030],
    maxExperienceMonths: 12,
    requiredSkills: ['Git', 'Community Building', 'Technical Writing'],
    requiredExam: 'None',
    officialUrl: 'https://education.github.com/experts',
    sourceType: 'Official source',
    sourceName: 'GitHub Education Portal',
    lastChecked: '2026-11-01 09:00 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Written Community Proposal -> 5-Minute Video Introduction -> 6-Week Module Training',
    requiredDocuments: ['Verified GitHub Student Developer Pack', 'At least 1 year remaining before graduation'],
    ppoAvailable: false,
    firstYearFriendly: true,
    discoveryDelayHours: 1.4,
  },
  {
    id: 'opp-jpmorgan-virtual-sim',
    title: 'Software Engineering Virtual Experience Simulation (Not an Employment Offer)',
    organization: 'JPMorgan Chase & Co. (via Forage)',
    category: 'Virtual experiences',
    classification: 'Virtual experience',
    summary:
      'Self-paced 5-hour practical engineering simulation covering stock price data feeds, TypeScript React perspective graphs, and patch submissions. Clearly classified as a virtual simulation, not an internship.',
    location: 'Remote (Self-Paced)',
    workMode: 'Remote',
    compensation: 'Verified Completion Certificate (Unpaid Simulation)',
    compensationType: 'Unpaid / Academic',
    deadline: 'Rolling',
    deadlineType: 'Rolling applications',
    eligibleStages: ['First Year', 'Second Year', 'Third Year', 'Final Year', 'Recent Graduate'],
    eligibleDegrees: [
      'B.Tech / B.E.',
      'B.Sc / BCA',
      'M.Tech / MCA',
      'M.Sc / Integrated Dual Degree',
      'B.Com / BBA / MBA',
      'B.A. / Humanities',
    ],
    eligibleBatches: [2025, 2026, 2027, 2028, 2029, 2030],
    maxExperienceMonths: 36,
    requiredSkills: ['Python', 'TypeScript', 'React', 'Git'],
    requiredExam: 'None',
    officialUrl: 'https://www.theforage.com/',
    sourceType: 'Authorized partner source',
    sourceName: 'Forage Official Partner Directory',
    lastChecked: '2026-11-01 07:00 IST',
    status: 'published',
    createdBy: 'system',
    selectionProcess: 'Open Enrollment -> Complete 3 Engineering Tasks -> Unlock Certificate',
    requiredDocuments: ['No resume or minimum CGPA required'],
    ppoAvailable: false,
    firstYearFriendly: true,
    discoveryDelayHours: 0.8,
  },
];

export interface RecurringProgram {
  id: string;
  name: string;
  organization: string;
  category: OpportunityCategory;
  typicalWindow: string;
  previousCycleSummary: string;
  nextExpectedStatus: 'Official window open' | 'Historically expected soon' | 'Preparation window active';
  preparationChecklist: string[];
  targetStages: AcademicStage[];
}

export const RECURRING_PROGRAMS: RecurringProgram[] = [
  {
    id: 'cycle-gsoc',
    name: 'Google Summer of Code (GSoC)',
    organization: 'Google Open Source',
    category: 'Open source',
    typicalWindow: 'Org List: Feb · Contributor Proposals: Mar–Apr',
    previousCycleSummary: '2026 Cycle: 195 mentoring organizations accepted; India led global contributor selections.',
    nextExpectedStatus: 'Preparation window active',
    preparationChecklist: [
      'Filter past GSoC organizations by your primary stack (Python, TypeScript, Rust, Go)',
      'Merge 2–3 bug-fix pull requests between November and January before orgs are announced',
      'Draft problem statement architecture with org maintainers in February',
    ],
    targetStages: ['First Year', 'Second Year', 'Third Year', 'Final Year'],
  },
  {
    id: 'cycle-sih',
    name: 'Smart India Hackathon (SIH)',
    organization: 'Ministry of Education Innovation Cell & AICTE',
    category: 'Hackathons',
    typicalWindow: 'Internal College Hackathons: Aug–Sep · Grand Finale: Nov–Dec',
    previousCycleSummary: '2025 Cycle: 250+ ministerial problem statements with INR 1,00,000 prize per statement.',
    nextExpectedStatus: 'Official window open',
    preparationChecklist: [
      'Form a 6-member cross-functional team including at least one female developer (mandatory rule)',
      'Select 2 problem statements from ministries with hardware/software fit',
      'Get SPOC endorsement from your college IIC coordinator',
    ],
    targetStages: ['First Year', 'Second Year', 'Third Year', 'Final Year'],
  },
  {
    id: 'cycle-mitacs',
    name: 'Mitacs Globalink Research Internship (Canada)',
    organization: 'Mitacs & AICTE India',
    category: 'Research',
    typicalWindow: 'Applications: Aug–Sep for following Summer cohort',
    previousCycleSummary: 'Fully funded 12-week summer research at Canadian universities for pre-final year undergraduates.',
    nextExpectedStatus: 'Historically expected soon',
    preparationChecklist: [
      'Maintain CGPA >= 8.0 (or 80%) by end of 4th/5th semester',
      'Secure 1–2 academic letters of recommendation from research faculty',
      'Prepare a valid passport before July',
    ],
    targetStages: ['Second Year', 'Third Year'],
  },
  {
    id: 'cycle-reliance-ug',
    name: 'Reliance Foundation Undergraduate & Postgraduate Scholarships',
    organization: 'Reliance Foundation',
    category: 'Scholarships',
    typicalWindow: 'Applications: Aug–Nov annually',
    previousCycleSummary: '5,000 UG scholars (up to INR 2L) and 100 PG scholars (up to INR 6L) awarded annually.',
    nextExpectedStatus: 'Official window open',
    preparationChecklist: [
      'Keep Class 12 marksheet and first-year college bonafide letter ready',
      'Obtain valid family income certificate from state authority',
      'Practice 60-minute verbal, numerical, and logical reasoning mock test',
    ],
    targetStages: ['First Year'],
  },
];

export interface OpportunityCollection {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  targetAudience: string;
  filterPredicate: (opp: OpportunityRecord) => boolean;
}

export const CURATED_COLLECTIONS: OpportunityCollection[] = [
  {
    id: 'col-first-year',
    slug: 'first-year-friendly-launchpad',
    title: 'Opportunities for First-Year Students',
    subtitle: 'Verified scholarships, open-source fellowships, student programs, and beginner hackathons that explicitly welcome 1st-year undergraduates.',
    targetAudience: '2029 & 2030 Batches · First Year',
    filterPredicate: (opp) => opp.eligibleStages.includes('First Year') || Boolean(opp.firstYearFriendly),
  },
  {
    id: 'col-2027-internships',
    slug: 'internships-for-2027-graduates',
    title: 'Internships & PPO Tracks for 2027 Batch',
    subtitle: 'High-impact product engineering internships, research attachments, and national hackathons offering Pre-Placement Interviews for 2027 graduates.',
    targetAudience: '2027 Batch · Third & Final Year',
    filterPredicate: (opp) =>
      opp.eligibleBatches.includes(2027) &&
      ['Internships', 'Hackathons', 'Research', 'Open source'].includes(opp.category),
  },
  {
    id: 'col-no-experience-jobs',
    slug: 'no-experience-fresher-opportunities',
    title: 'No-Experience Fresher Jobs & Off-Campus Drives',
    subtitle: 'Entry-level software roles, NQT-based recruitment, and research fellowships open to candidates with zero prior industry experience.',
    targetAudience: '2025, 2026 & 2027 Batches · 0 Months Experience',
    filterPredicate: (opp) =>
      ['Jobs', 'Exam-based recruitment', 'Fellowships'].includes(opp.category) &&
      resolveExperienceRequirement(opp).acceptsZeroExperience,
  },
  {
    id: 'col-gov-research',
    slug: 'government-psu-and-national-research',
    title: 'ISRO, DRDO, IIT & Government Opportunities',
    subtitle: 'Public-sector research internships, national laboratory fellowships, and Ministry of Education open-source initiatives with verified official portals.',
    targetAudience: 'STEM Undergraduates & Postgraduates',
    filterPredicate: (opp) => ['Government', 'Research', 'Fellowships'].includes(opp.category),
  },
  {
    id: 'col-scholarships-grants',
    slug: 'scholarships-and-student-grants',
    title: 'Scholarships, Grants & Student Leadership Programs',
    subtitle: 'Non-dilutive educational grants, merit-cum-means scholarships, and global campus developer programs.',
    targetAudience: 'All Academic Years',
    filterPredicate: (opp) => ['Scholarships', 'Student programs', 'Open source'].includes(opp.category),
  },
];

/**
 * Deterministic, transparent Eligibility Intelligence Engine (PRD Section 7.2 & Prompt 11 Section 6).
 * Never uses arbitrary AI match percentages. Returns explicit rule-by-rule verification
 * and maps to the 4 canonical Passport states:
 * - 'Likely eligible'
 * - 'Potential mismatch'
 * - 'More information needed'
 * - 'Not evaluated'
 */
export function evaluateEligibility(
  opp: OpportunityRecord,
  profile: StudentProfile
): EligibilityAssessment {
  const hardEval = evaluateHardOpportunityEligibility(opp, profile);
  return {
    status: hardEval.legacyStatus,
    passportState: hardEval.passportState,
    outcome: hardEval.outcome,
    reasons: hardEval.legacyReasons,
    headlineReason: hardEval.headlineReason,
    requirementEvaluations: hardEval.requirementEvaluations,
    missingInformationItems: hardEval.missingInformation,
    profileVersionHash: hardEval.profileVersionHash,
    opportunityVersionHash: hardEval.opportunityVersionHash,
  };
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const CALENDAR_DATE_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

function parseValidatedCalendarDateParts(
  input: string
): { year: number; month: number; day: number; key: string } | null {
  const match = CALENDAR_DATE_KEY_REGEX.exec(input.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return {
    year,
    month,
    day,
    key: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
}

function computeIstCalendarDayDiff(targetKey: string, anchorKey: string): number {
  const target = parseValidatedCalendarDateParts(targetKey);
  const anchor = parseValidatedCalendarDateParts(anchorKey);
  if (!target || !anchor) return 0;

  const targetUtcDay = Date.UTC(target.year, target.month - 1, target.day);
  const anchorUtcDay = Date.UTC(anchor.year, anchor.month - 1, anchor.day);
  return Math.round((targetUtcDay - anchorUtcDay) / MS_PER_DAY);
}

/**
 * Returns a canonical `YYYY-MM-DD` date key in India Standard Time (`Asia/Kolkata`, UTC+05:30).
 * Date-only `YYYY-MM-DD` strings are preserved directly without local-timezone drift.
 */
export function getIstCalendarDateKey(dateInput?: Date | string): string {
  if (typeof dateInput === 'string') {
    const exactCalendar = parseValidatedCalendarDateParts(dateInput);
    if (exactCalendar) {
      return exactCalendar.key;
    }
    const parsedMs = Date.parse(dateInput.trim());
    const effectiveMs = Number.isNaN(parsedMs) ? Date.now() : parsedMs;
    const istDate = new Date(effectiveMs + IST_OFFSET_MS);
    return `${String(istDate.getUTCFullYear()).padStart(4, '0')}-${String(
      istDate.getUTCMonth() + 1
    ).padStart(2, '0')}-${String(istDate.getUTCDate()).padStart(2, '0')}`;
  }

  const effectiveMs =
    dateInput instanceof Date && !Number.isNaN(dateInput.getTime())
      ? dateInput.getTime()
      : Date.now();
  const istDate = new Date(effectiveMs + IST_OFFSET_MS);
  return `${String(istDate.getUTCFullYear()).padStart(4, '0')}-${String(
    istDate.getUTCMonth() + 1
  ).padStart(2, '0')}-${String(istDate.getUTCDate()).padStart(2, '0')}`;
}

function resolveReferenceTimestampMs(referenceDate?: Date | string): number | null {
  if (referenceDate === undefined) {
    return Date.now();
  }
  if (referenceDate instanceof Date) {
    return Number.isNaN(referenceDate.getTime()) ? Date.now() : referenceDate.getTime();
  }
  if (typeof referenceDate === 'string') {
    if (CALENDAR_DATE_KEY_REGEX.test(referenceDate.trim())) {
      return null;
    }
    const parsed = Date.parse(referenceDate.trim());
    return Number.isNaN(parsed) ? Date.now() : parsed;
  }
  return Date.now();
}

export function isMissingOrUnspecifiedDeadlineText(deadline?: string | null): boolean {
  const normalized = (deadline || '').trim().toLowerCase();
  return (
    !normalized ||
    normalized === 'tba' ||
    normalized === 'tbd' ||
    normalized === 'unspecified' ||
    normalized === 'deadline unspecified' ||
    normalized === 'not specified' ||
    normalized === 'unknown' ||
    normalized === 'unknown availability' ||
    normalized === 'upcoming'
  );
}

/**
 * Detects contradictory deadline combinations such as a concrete calendar date
 * (especially a past date like "2026-11-28") combined with `deadlineType: "Rolling applications"`,
 * or a "Closed" deadline string paired with an active/rolling deadlineType.
 */
export function detectContradictoryDeadlineFields(
  opp: Pick<OpportunityRecord, 'deadline' | 'deadlineType'> & {
    deadlineExactAt?: string | null;
    availabilityStatus?: OpportunityAvailabilityStatus;
  },
  referenceDate?: Date | string
): {
  isContradictory: boolean;
  hasPastCalendarDate: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  const trimmed = (opp.deadline || '').trim();
  const parsedCalendar = parseValidatedCalendarDateParts(trimmed);
  const parsedExact =
    parseExactOfficialDeadlineTimestamp(opp.deadlineExactAt) ||
    parseExactOfficialDeadlineTimestamp(trimmed);

  let hasPastCalendarDate = false;
  if (parsedExact) {
    const refMs = resolveReferenceTimestampMs(referenceDate);
    if (refMs !== null) {
      hasPastCalendarDate = refMs >= parsedExact.epochMs;
    } else {
      const targetKey = getIstCalendarDateKey(new Date(parsedExact.epochMs));
      hasPastCalendarDate = computeIstCalendarDayDiff(targetKey, getIstCalendarDateKey(referenceDate)) < 0;
    }
  } else if (parsedCalendar) {
    const anchorIstKey = getIstCalendarDateKey(referenceDate);
    hasPastCalendarDate = computeIstCalendarDayDiff(parsedCalendar.key, anchorIstKey) < 0;
  }

  if (
    (opp.deadlineType === 'Rolling applications' || opp.availabilityStatus === 'explicit_rolling') &&
    (parsedCalendar || parsedExact)
  ) {
    reasons.push(
      hasPastCalendarDate
        ? `Contradictory deadline fields: past calendar date "${trimmed}" cannot be classified as "Rolling applications".`
        : `Contradictory deadline fields: concrete closing date "${trimmed}" is paired with "Rolling applications".`
    );
  }

  if (
    opp.deadlineType === 'Rolling applications' &&
    isMissingOrUnspecifiedDeadlineText(trimmed)
  ) {
    reasons.push(
      `Contradictory deadline fields: unspecified deadline "${trimmed || '(empty)'}" is labeled "Rolling applications" without rolling evidence.`
    );
  }

  if (
    /^closed\b/i.test(trimmed) &&
    opp.deadlineType !== 'Closed' &&
    opp.availabilityStatus !== 'closed_window'
  ) {
    reasons.push(
      `Contradictory deadline fields: deadline text "${trimmed}" indicates closed while deadlineType is "${opp.deadlineType}".`
    );
  }

  if (
    opp.availabilityStatus === 'closed_window' &&
    opp.deadlineType !== 'Closed' &&
    !hasPastCalendarDate
  ) {
    reasons.push(
      `Contradictory availability state: availabilityStatus is "closed_window" while deadlineType is "${opp.deadlineType}".`
    );
  }

  return {
    isContradictory: reasons.length > 0,
    hasPastCalendarDate,
    reasons,
  };
}

export function isExplicitRollingDeadline(
  deadline?: string | null,
  deadlineType?: OpportunityRecord['deadlineType'] | string | null
): boolean {
  const trimmed = (deadline || '').trim();
  // A concrete calendar date or exact closing timestamp is NEVER treated as rolling
  // even if deadlineType was erroneously set to "Rolling applications".
  if (parseValidatedCalendarDateParts(trimmed) || parseExactOfficialDeadlineTimestamp(trimmed)) {
    return false;
  }
  if (isMissingOrUnspecifiedDeadlineText(trimmed)) {
    return false;
  }
  const normalized = trimmed.toLowerCase();
  if (normalized === 'rolling' || normalized === 'rolling applications') {
    return deadlineType !== 'Closed' && deadlineType !== 'Deadline unspecified';
  }
  return deadlineType === 'Rolling applications' && !trimmed;
}

export interface ResolvedExperienceRequirement {
  kind:
    | 'zero_experience_explicit'
    | 'explicit_min_only'
    | 'explicit_max_only'
    | 'explicit_range'
    | 'unknown';
  minMonths: number | null;
  maxMonths: number | null;
  /** True ONLY when zero prior experience (0 months) is explicitly permitted; NEVER true when unknown. */
  acceptsZeroExperience: boolean;
  displayLabel: string;
}

/**
 * Resolves an opportunity's experience requirement without conflating omitted/unknown
 * requirements with zero-experience fresher eligibility.
 */
export function resolveExperienceRequirement(
  opp: Pick<
    OpportunityRecord,
    'minExperienceMonths' | 'maxExperienceMonths' | 'experienceRequirementStatus' | 'unknownEligibilityFields'
  >
): ResolvedExperienceRequirement {
  const unknownFields = Array.isArray(opp.unknownEligibilityFields)
    ? opp.unknownEligibilityFields.map((f) => f.toLowerCase())
    : [];
  const explicitlyUnknown =
    opp.experienceRequirementStatus === 'unknown' || unknownFields.includes('experience');

  const hasMin =
    typeof opp.minExperienceMonths === 'number' &&
    Number.isFinite(opp.minExperienceMonths) &&
    opp.minExperienceMonths >= 0;
  const hasMax =
    typeof opp.maxExperienceMonths === 'number' &&
    Number.isFinite(opp.maxExperienceMonths) &&
    opp.maxExperienceMonths >= 0;

  if (explicitlyUnknown || (!hasMin && !hasMax)) {
    return {
      kind: 'unknown',
      minMonths: null,
      maxMonths: null,
      acceptsZeroExperience: false,
      displayLabel: 'Not specified in official notice (verify before applying)',
    };
  }

  const minVal = hasMin ? (opp.minExperienceMonths as number) : 0;
  const maxVal = hasMax ? (opp.maxExperienceMonths as number) : null;

  if (
    opp.experienceRequirementStatus === 'zero_experience_explicit' ||
    (minVal === 0 && maxVal === 0)
  ) {
    return {
      kind: 'zero_experience_explicit',
      minMonths: 0,
      maxMonths: maxVal,
      acceptsZeroExperience: true,
      displayLabel:
        maxVal === null
          ? 'No prior experience required (Freshers explicitly eligible; maximum not disclosed)'
          : maxVal > 0
            ? `0–${maxVal} months (Freshers explicitly eligible)`
            : '0 months (Freshers explicitly eligible)',
    };
  }

  if (hasMin && minVal > 0 && maxVal === null) {
    return {
      kind: 'explicit_min_only',
      minMonths: minVal,
      maxMonths: null,
      acceptsZeroExperience: false,
      displayLabel: `At least ${minVal} months experience`,
    };
  }

  if (hasMin && minVal > 0 && maxVal !== null) {
    return {
      kind: 'explicit_range',
      minMonths: minVal,
      maxMonths: maxVal,
      acceptsZeroExperience: false,
      displayLabel: `${minVal}–${maxVal} months experience`,
    };
  }

  // minVal === 0 and maxVal > 0
  return {
    kind: 'explicit_max_only',
    minMonths: 0,
    maxMonths: maxVal,
    acceptsZeroExperience: true,
    displayLabel: `0–${maxVal} months (Up to ${maxVal} months experience)`,
  };
}

const EXACT_DEADLINE_MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function normalizeHourMinuteSecond(
  hourRaw: number,
  minuteRaw: number,
  secondRaw: number,
  ampm?: string
): { hh: string; mm: string; ss: string } | null {
  let hour = hourRaw;
  if (ampm) {
    const lower = ampm.toLowerCase().replace(/\./g, '');
    if (hour < 1 || hour > 12) return null;
    if (lower === 'pm' && hour !== 12) hour += 12;
    if (lower === 'am' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  if (minuteRaw < 0 || minuteRaw > 59 || secondRaw < 0 || secondRaw > 59) return null;
  return {
    hh: String(hour).padStart(2, '0'),
    mm: String(minuteRaw).padStart(2, '0'),
    ss: String(secondRaw).padStart(2, '0'),
  };
}

function resolveTimezoneOffsetFromText(rawText: string): { offset: string; label: string } {
  if (/\b(?:UTC|GMT)\b/i.test(rawText)) {
    return { offset: 'Z', label: 'UTC' };
  }
  const explicitOffset = rawText.match(/([+-](?:0\d|1[0-4]):[0-5]\d)/);
  if (explicitOffset) {
    return { offset: explicitOffset[1], label: explicitOffset[1] };
  }
  // Indian notices and IST mentions default to +05:30
  return { offset: '+05:30', label: 'IST' };
}

/**
 * Extracts an exact official closing timestamp (e.g., "15 December 2026, 5:00 PM IST" ->
 * "2026-12-15T17:00:00+05:30") ONLY when the source text explicitly includes a closing time.
 * Returns null for date-only values so date-only deadlines retain the IST end-of-day rule.
 */
export function parseExactOfficialDeadlineTimestamp(
  rawText: string | undefined | null
): {
  isoTimestamp: string;
  calendarDate: string;
  timezoneLabel: string;
  epochMs: number;
} | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  // 1. Direct ISO-8601 timestamp with time component and explicit timezone offset/Z
  const isoTsMatch = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/i
  );
  if (isoTsMatch) {
    const dateKey = isoTsMatch[1];
    if (!parseValidatedCalendarDateParts(dateKey)) return null;
    const hms = normalizeHourMinuteSecond(
      Number(isoTsMatch[2]),
      Number(isoTsMatch[3]),
      isoTsMatch[4] ? Number(isoTsMatch[4]) : 0
    );
    if (!hms) return null;
    const tz = isoTsMatch[5].toUpperCase();
    const isoTimestamp = `${dateKey}T${hms.hh}:${hms.mm}:${hms.ss}${tz}`;
    const epochMs = Date.parse(isoTimestamp);
    if (!Number.isFinite(epochMs)) return null;
    return {
      isoTimestamp,
      calendarDate: dateKey,
      timezoneLabel: tz === '+05:30' ? 'IST' : tz === 'Z' ? 'UTC' : tz,
      epochMs,
    };
  }

  // Extract explicit clock time (requires either AM/PM or HH:MM with hrs/IST/UTC/at/by context)
  const timeMatch = trimmed.match(
    /\b(?:at|by|until|till|before|on|,|\s)\s*(\d{1,2})(?::(\d{2}))(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?:\s*(?:hrs?|hours?))?(?:\s*(IST|UTC|GMT|[+-]\d{2}:\d{2}))?\b/i
  ) || trimmed.match(
    /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?:\s*(IST|UTC|GMT|[+-]\d{2}:\d{2}))?\b/i
  );
  if (!timeMatch) return null;

  const hasAmPm = Boolean(timeMatch[4] || (timeMatch.length <= 5 && timeMatch[3] && /[ap]\.?m\.?/i.test(timeMatch[3])));
  let hourRaw: number;
  let minuteRaw: number;
  let secondRaw = 0;
  let ampm: string | undefined;

  if (timeMatch[2] !== undefined && /^\d{2}$/.test(timeMatch[2]) && (!timeMatch[3] || /^\d{2}$/.test(timeMatch[3]))) {
    hourRaw = Number(timeMatch[1]);
    minuteRaw = Number(timeMatch[2]);
    secondRaw = timeMatch[3] ? Number(timeMatch[3]) : 0;
    ampm = timeMatch[4] || undefined;
  } else {
    hourRaw = Number(timeMatch[1]);
    minuteRaw = timeMatch[2] ? Number(timeMatch[2]) : 0;
    ampm = timeMatch[3] || undefined;
  }

  // Require either AM/PM, timezone label, or "hrs" to avoid misparsing random colon text as a time
  if (!hasAmPm && !/\b(?:IST|UTC|GMT|hrs?|hours?|T\d{2}:\d{2})\b/i.test(trimmed)) {
    return null;
  }

  const hms = normalizeHourMinuteSecond(hourRaw, minuteRaw, secondRaw, ampm);
  if (!hms) return null;

  // Extract calendar date from raw text
  let calendarDate: string | null = null;

  const isoDateMatch = trimmed.match(/\b(202[4-9]|203[0-2])-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (isoDateMatch) {
    calendarDate = `${isoDateMatch[1]}-${isoDateMatch[2]}-${isoDateMatch[3]}`;
  }

  if (!calendarDate) {
    const dmyNamed = trimmed.match(
      /\b([0-3]?\d)(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[,\s]+(202[4-9]|203[0-2])\b/i
    );
    if (dmyNamed) {
      const m = EXACT_DEADLINE_MONTH_MAP[dmyNamed[2].toLowerCase()];
      if (m) calendarDate = `${dmyNamed[3]}-${m}-${dmyNamed[1].padStart(2, '0')}`;
    }
  }

  if (!calendarDate) {
    const mdyNamed = trimmed.match(
      /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+([0-3]?\d)(?:st|nd|rd|th)?[,\s]+(202[4-9]|203[0-2])\b/i
    );
    if (mdyNamed) {
      const m = EXACT_DEADLINE_MONTH_MAP[mdyNamed[1].toLowerCase()];
      if (m) calendarDate = `${mdyNamed[3]}-${m}-${mdyNamed[2].padStart(2, '0')}`;
    }
  }

  if (!calendarDate) {
    const dmySlash = trimmed.match(/\b([0-3]?\d)[/-]([01]?\d)[/-](202[4-9]|203[0-2])\b/);
    if (dmySlash) {
      const d = Number(dmySlash[1]);
      const m = Number(dmySlash[2]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        calendarDate = `${dmySlash[3]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
  }

  if (!calendarDate || !parseValidatedCalendarDateParts(calendarDate)) {
    return null;
  }

  const tzInfo = resolveTimezoneOffsetFromText(trimmed);
  const isoTimestamp = `${calendarDate}T${hms.hh}:${hms.mm}:${hms.ss}${tzInfo.offset}`;
  const epochMs = Date.parse(isoTimestamp);
  if (!Number.isFinite(epochMs)) return null;

  return {
    isoTimestamp,
    calendarDate,
    timezoneLabel: tzInfo.label,
    epochMs,
  };
}

/**
 * Returns the canonical UTC timestamp (ms) when an opportunity deadline closes:
 * - When `deadlineExactAt` (or an exact timestamp inside `deadline`) is present, uses that exact
 *   closing instant and NEVER extends it to midnight.
 * - Date-only `YYYY-MM-DD` stays actionable through 23:59:59.999 IST (`+05:30`).
 * - Explicit rolling or missing/unparseable deadlines return `null`.
 */
export function getOpportunityDeadlineEndMs(
  deadline?: string | null,
  deadlineExactAt?: string | null
): number | null {
  if (deadlineExactAt && typeof deadlineExactAt === 'string') {
    const exact = parseExactOfficialDeadlineTimestamp(deadlineExactAt);
    if (exact) return exact.epochMs;
    const directMs = Date.parse(deadlineExactAt.trim());
    if (Number.isFinite(directMs)) return directMs;
  }
  const trimmed = (deadline || '').trim();
  if (!trimmed || isExplicitRollingDeadline(trimmed)) {
    return null;
  }
  const exactInDeadline = parseExactOfficialDeadlineTimestamp(trimmed);
  if (exactInDeadline) {
    return exactInDeadline.epochMs;
  }
  const exactCalendar = parseValidatedCalendarDateParts(trimmed);
  if (exactCalendar) {
    const endOfIstDayMs = Date.parse(`${exactCalendar.key}T23:59:59.999+05:30`);
    return Number.isNaN(endOfIstDayMs) ? null : endOfIstDayMs;
  }
  const parsedMs = Date.parse(trimmed);
  return Number.isNaN(parsedMs) ? null : parsedMs;
}

/**
 * Computes deadline urgency relative to the actual current IST (`Asia/Kolkata`) date
 * or an explicitly injected reference date/timestamp for deterministic testing.
 * - Preserves exact official closing timestamps (`deadlineExactAt`) without extending to midnight.
 * - Uses IST end-of-day (`23:59:59+05:30`) only for date-only `YYYY-MM-DD` deadlines.
 * - Never infers rolling availability from missing deadline information.
 */
export function getDeadlineMetrics(
  deadline: string,
  referenceDate?: Date | string,
  deadlineExactAt?: string | null
): {
  daysRemaining: number | null;
  label: string;
  isClosingSoon: boolean;
  isExpired: boolean;
  isRolling: boolean;
  isMissingDeadline: boolean;
} {
  const trimmed = (deadline || '').trim();
  const exactTs =
    parseExactOfficialDeadlineTimestamp(deadlineExactAt) ||
    parseExactOfficialDeadlineTimestamp(trimmed);

  if ((!trimmed && !exactTs) || (!exactTs && isMissingOrUnspecifiedDeadlineText(trimmed))) {
    return {
      daysRemaining: null,
      label: /^upcoming$/i.test(trimmed) ? 'Upcoming window' : 'Deadline unspecified',
      isClosingSoon: false,
      isExpired: false,
      isRolling: false,
      isMissingDeadline: true,
    };
  }
  if (!exactTs && isExplicitRollingDeadline(trimmed)) {
    return {
      daysRemaining: null,
      label: 'Rolling window',
      isClosingSoon: false,
      isExpired: false,
      isRolling: true,
      isMissingDeadline: false,
    };
  }

  const anchorIstKey = getIstCalendarDateKey(referenceDate);

  if (exactTs) {
    const targetIstKey = getIstCalendarDateKey(new Date(exactTs.epochMs));
    const diffDays = computeIstCalendarDayDiff(targetIstKey, anchorIstKey);
    const refMs = resolveReferenceTimestampMs(referenceDate);

    // Exact closing timestamp enforcement: closed AT or AFTER exact closing instant (refMs >= exactMs).
    if (refMs !== null) {
      if (refMs >= exactTs.epochMs) {
        return {
          daysRemaining: diffDays < 0 ? diffDays : 0,
          label: diffDays < 0 ? `Closed ${Math.abs(diffDays)}d ago` : 'Closed today',
          isClosingSoon: false,
          isExpired: true,
          isRolling: false,
          isMissingDeadline: false,
        };
      }
      if (diffDays <= 0) {
        return {
          daysRemaining: 0,
          label: 'Closes today',
          isClosingSoon: true,
          isExpired: false,
          isRolling: false,
          isMissingDeadline: false,
        };
      }
      return {
        daysRemaining: diffDays,
        label: `Closes in ${diffDays}d`,
        isClosingSoon: diffDays <= 14,
        isExpired: false,
        isRolling: false,
        isMissingDeadline: false,
      };
    }

    // Date-only referenceDate string (e.g. '2026-12-16'): compare by IST calendar day
    if (diffDays < 0) {
      return {
        daysRemaining: diffDays,
        label: `Closed ${Math.abs(diffDays)}d ago`,
        isClosingSoon: false,
        isExpired: true,
        isRolling: false,
        isMissingDeadline: false,
      };
    }
    if (diffDays === 0) {
      return {
        daysRemaining: 0,
        label: 'Closes today',
        isClosingSoon: true,
        isExpired: false,
        isRolling: false,
        isMissingDeadline: false,
      };
    }
    return {
      daysRemaining: diffDays,
      label: `Closes in ${diffDays}d`,
      isClosingSoon: diffDays <= 14,
      isExpired: false,
      isRolling: false,
      isMissingDeadline: false,
    };
  }

  const exactCalendar = parseValidatedCalendarDateParts(trimmed);

  let diffDays: number;
  let sameDayAlreadyPassed = false;

  if (exactCalendar) {
    diffDays = computeIstCalendarDayDiff(exactCalendar.key, anchorIstKey);
  } else {
    const parsedTargetMs = Date.parse(trimmed);
    if (Number.isNaN(parsedTargetMs)) {
      return {
        daysRemaining: null,
        label: trimmed,
        isClosingSoon: false,
        isExpired: false,
        isRolling: false,
        isMissingDeadline: false,
      };
    }

    const targetIstKey = getIstCalendarDateKey(new Date(parsedTargetMs));
    diffDays = computeIstCalendarDayDiff(targetIstKey, anchorIstKey);

    const refMs = resolveReferenceTimestampMs(referenceDate);
    if (diffDays === 0 && refMs !== null && refMs >= parsedTargetMs) {
      sameDayAlreadyPassed = true;
    }
  }

  if (diffDays < 0) {
    return {
      daysRemaining: diffDays,
      label: `Closed ${Math.abs(diffDays)}d ago`,
      isClosingSoon: false,
      isExpired: true,
      isRolling: false,
      isMissingDeadline: false,
    };
  }
  if (diffDays === 0 && sameDayAlreadyPassed) {
    return {
      daysRemaining: 0,
      label: 'Closed today',
      isClosingSoon: false,
      isExpired: true,
      isRolling: false,
      isMissingDeadline: false,
    };
  }
  if (diffDays === 0) {
    return {
      daysRemaining: 0,
      label: 'Closes today',
      isClosingSoon: true,
      isExpired: false,
      isRolling: false,
      isMissingDeadline: false,
    };
  }
  if (diffDays <= 14) {
    return {
      daysRemaining: diffDays,
      label: `Closes in ${diffDays}d`,
      isClosingSoon: true,
      isExpired: false,
      isRolling: false,
      isMissingDeadline: false,
    };
  }
  return {
    daysRemaining: diffDays,
    label: `Closes in ${diffDays}d`,
    isClosingSoon: false,
    isExpired: false,
    isRolling: false,
    isMissingDeadline: false,
  };
}

/**
 * Authoritative IST expiration check for an opportunity record.
 * - Returns true if status/lifecycle/deadlineType explicitly marks the listing closed/expired.
 * - Returns false for explicitly rolling opportunities.
 * - Returns false for missing deadlines (never inferred as rolling).
 * - When `deadlineExactAt` is present (e.g., `2026-12-15T17:00:00+05:30`), expires strictly at
 *   that closing timestamp (never extended to midnight).
 * - For date-only `YYYY-MM-DD`, stays actionable through 23:59:59 IST (`Asia/Kolkata`).
 */
export function isOpportunityDeadlineExpired(
  opp: Pick<OpportunityRecord, 'deadline' | 'deadlineType' | 'status' | 'lifecycleState'> & {
    deadlineExactAt?: string;
    availabilityStatus?: OpportunityAvailabilityStatus;
  },
  referenceDate?: Date | string
): boolean {
  if (
    opp.status === 'expired' ||
    opp.lifecycleState === 'expired' ||
    opp.lifecycleState === 'closed' ||
    opp.deadlineType === 'Closed' ||
    opp.availabilityStatus === 'closed_window'
  ) {
    return true;
  }

  const trimmed = (opp.deadline || '').trim();
  if (/^closed\b/i.test(trimmed)) {
    return true;
  }

  // Always check concrete date / exact timestamp BEFORE considering rolling classification,
  // so contradictory records like (deadline: "2026-11-28", deadlineType: "Rolling applications")
  // NEVER silently pass expiry checks.
  const hasConcreteDate =
    Boolean(opp.deadlineExactAt) ||
    Boolean(parseValidatedCalendarDateParts(trimmed)) ||
    Boolean(parseExactOfficialDeadlineTimestamp(trimmed));

  if (hasConcreteDate) {
    return getDeadlineMetrics(trimmed, referenceDate, opp.deadlineExactAt).isExpired;
  }

  if (isExplicitRollingDeadline(trimmed, opp.deadlineType)) {
    return false;
  }
  if (!trimmed || isMissingOrUnspecifiedDeadlineText(trimmed)) {
    return false;
  }
  return getDeadlineMetrics(trimmed, referenceDate, opp.deadlineExactAt).isExpired;
}
