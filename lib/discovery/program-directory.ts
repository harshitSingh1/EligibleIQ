import type { OpportunityRecord, StudentProfile } from '@/lib/opportunities-data';
import { CAREER_HUBS, selectCareerHubOpenings, type CareerHubId } from './career-hubs';

export interface ProgramStepDetail {
  label: string;
  detail: string;
}

export interface ProgramOfficialResource {
  label: string;
  url: string;
  note: string;
}

export type ProgramCondition =
  | 'verified_open'
  | 'unannounced'
  | 'seasonal_reference'
  | 'dormant'
  | 'suspended'
  | 'discontinued';

export type ProgramOutcomeClassification =
  | 'research_internship'
  | 'research_fellowship'
  | 'open_source_mentorship'
  | 'student_developer_program'
  | 'competition_hiring'
  | 'virtual_simulation_practice'
  | 'training_coursework'
  | 'graduate_apprenticeship'
  | 'qualification_portal'
  | 'direct_employer_hiring'
  | 'government_internship'
  | 'scholarship_grant'
  | 'international_program';

export type StudentStageTag =
  | 'early_year'
  | 'pre_final_year'
  | 'final_year'
  | 'fresh_graduate'
  | 'postgraduate';

export interface ProgramEligibilityInfo {
  stages: readonly StudentStageTag[];
  stageLabels: readonly string[];
  degrees: readonly string[];
  summary: string;
  note?: string;
}

export interface ProgramQualificationRelation {
  examKey?: string;
  distinctionNote: string;
  acceptanceScope: string;
}

export interface ProgramHistoricalGuidance {
  timingLabel: string;
  note: string;
}

export interface ProgramSourceProvenance {
  officialSourceUrl: string;
  evidenceSummary: string;
  lastReviewedLabel: string;
}

export interface RecurringProgram {
  slug: string;
  name: string;
  organization: string;
  hub: CareerHubId;
  categoryLabel: string;
  formatNote: string;
  url: string;
  overview: string;
  aliases: readonly string[];
  preparation: readonly string[];
  stepDetails: readonly ProgramStepDetail[];
  resources: readonly ProgramOfficialResource[];
  programCondition?: ProgramCondition;
  outcomeClassification?: ProgramOutcomeClassification;
  geography?: 'India' | 'International' | 'Global / Remote';
  eligibilityInfo?: ProgramEligibilityInfo;
  qualificationRelationship?: ProgramQualificationRelation;
  possibleOutcomes?: readonly string[];
  historicalGuidance?: ProgramHistoricalGuidance;
  sourceProvenance?: ProgramSourceProvenance;
}

export interface EditorialProviderGroup {
  name: string;
  focus: string;
  primaryUrl: string;
  hubs: readonly CareerHubId[];
  programs: readonly RecurringProgram[];
}

export const PROGRAM_CONDITION_META: Record<
  ProgramCondition,
  { label: string; description: string }
> = {
  verified_open: {
    label: 'Verified open cycle',
    description: 'Active window confirmed from an official HTTPS announcement.',
  },
  seasonal_reference: {
    label: 'Seasonal reference',
    description: 'Established recurring program; check the official portal for current intake dates.',
  },
  unannounced: {
    label: 'Dates unannounced',
    description: 'Current cycle dates are not officially confirmed yet. Prepare ahead without guessing dates.',
  },
  dormant: {
    label: 'Dormant / Verify status',
    description: 'Historically recurring program whose recent cycles appear inactive; confirm directly on the official portal.',
  },
  suspended: {
    label: 'Temporarily suspended',
    description: 'Program intake is paused per official announcements; monitor host notices for resumption.',
  },
  discontinued: {
    label: 'Discontinued',
    description: 'Retained for reference only; no new cohorts are expected unless officially relaunched.',
  },
};

export const OUTCOME_CLASSIFICATION_LABELS: Record<ProgramOutcomeClassification, string> = {
  research_internship: 'Research internship',
  research_fellowship: 'Research fellowship',
  open_source_mentorship: 'Open-source mentorship',
  student_developer_program: 'Student developer & leadership',
  competition_hiring: 'Competition / hiring challenge',
  virtual_simulation_practice: 'Practice simulation only (not employment)',
  training_coursework: 'Structured training & coursework',
  graduate_apprenticeship: 'Supervised apprenticeship',
  qualification_portal: 'Qualification score & portal',
  direct_employer_hiring: 'Direct employer recruitment',
  government_internship: 'Government internship scheme',
  scholarship_grant: 'Scholarship & educational grant',
  international_program: 'International student program',
};

export const STUDENT_STAGE_LABELS: Record<StudentStageTag, string> = {
  early_year: 'Early Year (1st-2nd)',
  pre_final_year: 'Pre-Final Year (3rd)',
  final_year: 'Final Year',
  fresh_graduate: 'Fresh Graduate',
  postgraduate: 'Postgraduate / PhD',
};

function defaultOutcomeForHub(hub: CareerHubId): ProgramOutcomeClassification {
  switch (hub) {
    case 'research-fellowships':
      return 'research_internship';
    case 'open-source':
      return 'open_source_mentorship';
    case 'developer-programs':
      return 'student_developer_program';
    case 'hackathons':
      return 'competition_hiring';
    case 'virtual-experience':
      return 'virtual_simulation_practice';
    case 'apprenticeships':
      return 'graduate_apprenticeship';
    case 'scholarships':
      return 'scholarship_grant';
    case 'exam-to-career':
      return 'qualification_portal';
    case 'government-tech':
      return 'direct_employer_hiring';
    case 'freshers':
      return 'direct_employer_hiring';
    case 'internships':
    default:
      return 'government_internship';
  }
}

export function getProgramCondition(program: RecurringProgram): ProgramCondition {
  return program.programCondition || 'seasonal_reference';
}

export function getProgramOutcomeClassification(
  program: RecurringProgram
): ProgramOutcomeClassification {
  return program.outcomeClassification || defaultOutcomeForHub(program.hub);
}

export function getProgramOutcomeLabel(program: RecurringProgram): string {
  return OUTCOME_CLASSIFICATION_LABELS[getProgramOutcomeClassification(program)];
}

export function getProgramConditionLabel(program: RecurringProgram): string {
  return PROGRAM_CONDITION_META[getProgramCondition(program)].label;
}

const STANDARD_STEPS: readonly ProgramStepDetail[] = [
  {
    label: 'Read official guidelines',
    detail: 'Confirm the active notice, eligible degree rules, and submission channel on the official site.',
  },
  {
    label: 'Check academic & stage fit',
    detail: 'Verify current semester standing, CGPA or score rules, and required endorsements.',
  },
  {
    label: 'Prepare supporting proof',
    detail: 'Organize transcripts, NOC or recommendation letters, and domain project evidence.',
  },
];

const STANDARD_PREP: readonly string[] = [
  'Read official guidelines',
  'Check academic and stage fit',
  'Prepare supporting proof',
];

function makeProgramEntry(
  entry: Omit<RecurringProgram, 'aliases' | 'preparation' | 'stepDetails' | 'resources'> & {
    aliases?: readonly string[];
    preparation?: readonly string[];
    stepDetails?: readonly ProgramStepDetail[];
    resources?: readonly ProgramOfficialResource[];
    resourceNote?: string;
  }
): RecurringProgram {
  const stepDetails = entry.stepDetails ?? STANDARD_STEPS;
  const preparation = entry.preparation ?? STANDARD_PREP;
  const aliases = entry.aliases ?? [entry.name];
  const resources: readonly ProgramOfficialResource[] = entry.resources ?? [
    {
      label: `${entry.organization} Official Portal`,
      url: entry.url,
      note:
        entry.resourceNote ||
        'Official institutional program page; check directly for verified cycle dates and instructions.',
    },
  ];
  return {
    ...entry,
    aliases,
    preparation,
    stepDetails,
    resources,
    sourceProvenance: entry.sourceProvenance ?? {
      officialSourceUrl: entry.url,
      evidenceSummary: `Official ${entry.organization} program portal verified.`,
      lastReviewedLabel: 'Official HTTPS source reviewed',
    },
  };
}

export const PROGRAMS: readonly RecurringProgram[] = [
  // =========================================================================
  // 1. OPEN-SOURCE MENTORSHIPS
  // =========================================================================
  {
    slug: 'gsoc',
    name: 'Google Summer of Code',
    organization: 'Google',
    hub: 'open-source',
    categoryLabel: 'Open-source mentorship',
    formatNote: 'Mentored open-source track · Not Google employment',
    url: 'https://summerofcode.withgoogle.com/',
    overview:
      'Mentored open-source contributions with participating host organizations. Not Google employment.',
    aliases: ['Google Summer of Code', 'GSoC'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['Any eligible discipline (18+ years, open-source newcomer)'],
      summary: 'Open to students and beginner open-source contributors globally who meet host country rules.',
      note: 'Participation is mentored open-source work with host orgs, never a Google job or internship.',
    },
    possibleOutcomes: ['Mentored open-source project completion', 'Stipend governed by host rules', 'Public upstream portfolio'],
    historicalGuidance: {
      timingLabel: 'Typically Spring applications for Summer coding',
      note: 'Host organizations are generally announced early in the year; always verify exact timelines on the official GSoC site.',
    },
    preparation: [
      'Explore participating projects',
      'Read contribution guidelines',
      'Discuss ideas with mentors',
      'Draft a proposal',
    ],
    stepDetails: [
      {
        label: 'Explore participating projects',
        detail: 'Shortlist repositories aligned with your language stack and issue history.',
      },
      {
        label: 'Read contribution guidelines',
        detail: 'Follow repository setup docs, style rules, and beginner issue labels.',
      },
      {
        label: 'Discuss ideas with mentors',
        detail: 'Share small pull requests and clarify project scope in public channels.',
      },
      {
        label: 'Draft a proposal',
        detail: 'Document realistic milestones, deliverables, and availability for review.',
      },
    ],
    resources: [
      {
        label: 'Google Summer of Code Portal',
        url: 'https://summerofcode.withgoogle.com/',
        note: 'Official program handbook, eligibility rules, and host organization archive.',
      },
    ],
    sourceProvenance: {
      officialSourceUrl: 'https://summerofcode.withgoogle.com/',
      evidenceSummary: 'Google Open Source official GSoC handbook and organization directory.',
      lastReviewedLabel: 'Official HTTPS source reviewed',
    },
  },
  {
    slug: 'outreachy',
    name: 'Outreachy',
    organization: 'Outreachy',
    hub: 'open-source',
    categoryLabel: 'Open-source internship',
    formatNote: 'Paid remote mentorship · Cycle-specific eligibility',
    url: 'https://www.outreachy.org/',
    overview:
      'Paid, remote open-source and open-science internships with cycle-specific eligibility rules.',
    aliases: ['Outreachy'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Undergraduate', 'Fresh Graduate', 'Career Switcher'],
      degrees: ['Open to programming, documentation, design, and data science contributors'],
      summary: 'Two cohorts annually; initial application checks time-commitment and underrepresented group eligibility.',
    },
    possibleOutcomes: ['12-week remote mentored internship', 'Verified open-source contribution record'],
    historicalGuidance: {
      timingLabel: 'Biannual cohorts (May-Aug and Dec-Mar)',
      note: 'Initial eligibility applications open several months ahead of each cohort.',
    },
    preparation: [
      'Review eligibility',
      'Explore projects',
      'Prepare contributions',
      'Check application instructions',
    ],
    stepDetails: [
      {
        label: 'Review eligibility',
        detail: 'Verify initial application criteria and academic/time-commitment rules.',
      },
      {
        label: 'Explore projects',
        detail: 'Browse approved host communities once the official project list opens.',
      },
      {
        label: 'Prepare contributions',
        detail: 'Record meaningful initial contributions with mentor feedback.',
      },
      {
        label: 'Check application instructions',
        detail: 'Submit your final project timeline directly on the official portal.',
      },
    ],
    resources: [
      {
        label: 'Outreachy Official Portal',
        url: 'https://www.outreachy.org/',
        note: 'Official applicant guide, initial application rules, and project directory.',
      },
    ],
  },
  {
    slug: 'lfx-mentorship',
    name: 'LFX Mentorship',
    organization: 'Linux Foundation',
    hub: 'open-source',
    categoryLabel: 'Infrastructure mentorship',
    formatNote: 'Cloud-native & kernel projects · Term-based cohorts',
    url: 'https://lfx.linuxfoundation.org/tools/mentorship/',
    overview:
      'Structured mentorship cohorts across Linux Foundation, CNCF, and open infrastructure projects.',
    aliases: ['LFX Mentorship', 'LFX'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Undergraduate', 'Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'BCA', 'MCA', 'M.Tech / M.E.', 'B.Sc.'],
      summary: 'Spring, Summer, and Fall cohorts across CNCF, Hyperledger, and Linux kernel repositories.',
    },
    possibleOutcomes: ['Paid open-infrastructure mentorship', 'CNCF / Linux Foundation project experience'],
    historicalGuidance: {
      timingLabel: 'Three annual terms (Spring, Summer, Fall)',
      note: 'Term application dates vary per foundation and project card.',
    },
    preparation: [
      'Explore projects',
      'Review prerequisites',
      'Prepare portfolio',
      'Check application instructions',
    ],
    stepDetails: [
      {
        label: 'Explore projects',
        detail: 'Inspect active Linux Foundation and CNCF mentorship project cards.',
      },
      {
        label: 'Review prerequisites',
        detail: 'Confirm required tooling, systems fundamentals, and weekly hours.',
      },
      {
        label: 'Prepare portfolio',
        detail: 'Highlight public commits, architecture notes, and technical writing.',
      },
      {
        label: 'Check application instructions',
        detail: 'Complete project-specific screening tasks and cover notes on LFX.',
      },
    ],
    resources: [
      {
        label: 'LFX Mentorship Platform',
        url: 'https://lfx.linuxfoundation.org/tools/mentorship/',
        note: 'Official Linux Foundation mentorship catalog and mentee documentation.',
      },
    ],
  },
  {
    slug: 'c4gt-dmp',
    name: 'Code for GovTech Dedicated Mentoring Program',
    organization: 'Code for GovTech',
    hub: 'open-source',
    categoryLabel: 'Digital public goods mentorship',
    formatNote: 'Official resource · Current availability not asserted',
    url: 'https://app.codeforgovtech.in/',
    overview:
      'Open-source mentoring focused on digital public goods. Check current cohort selection and project terms.',
    aliases: ['Code for GovTech Dedicated Mentoring Program', 'C4GT', 'C4GT DMP'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Undergraduate', 'Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'BCA', 'MCA', 'B.Sc.', 'M.Sc.'],
      summary: 'Targets Indian engineering and technology students contributing to open Digital Public Goods.',
    },
    possibleOutcomes: ['Mentored civic-tech contributions', 'Stipend and completion recognition per cohort terms'],
    historicalGuidance: {
      timingLabel: 'Typically Summer mentorship window',
      note: 'Project discovery and proposal evaluation occur ahead of summer breaks.',
    },
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'Code for GovTech Portal',
        url: 'https://app.codeforgovtech.in/',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'summer-of-bitcoin',
    name: 'Summer of Bitcoin',
    organization: 'Summer of Bitcoin',
    hub: 'open-source',
    categoryLabel: 'Open-source mentorship',
    formatNote: 'Global student open-source mentorship · Bitcoin ecosystem',
    url: 'https://www.summerofbitcoin.org/',
    overview:
      'Global remote summer internship and mentorship program introducing university students to Bitcoin open-source development and design.',
    aliases: ['Summer of Bitcoin', 'SoB'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['University students globally (development & UI/UX design tracks)'],
      summary: 'Open to full-time university students worldwide with coding or design screening tasks.',
    },
    possibleOutcomes: ['Mentored open-source internship', 'Bitcoin protocol or design project deliverables'],
    historicalGuidance: {
      timingLabel: 'Typically Jan-Mar screening for Summer cohorts',
      note: 'Includes initial technical screening challenges before project proposal selection.',
    },
  }),
  makeProgramEntry({
    slug: 'season-of-kde',
    name: 'Season of KDE',
    organization: 'KDE Community',
    hub: 'open-source',
    categoryLabel: 'Open-source mentorship',
    formatNote: 'Remote mentorship · Beginner-friendly KDE projects',
    url: 'https://season.kde.org/',
    overview:
      'Mentored open-source program by KDE offering students and newcomers structured guidance across Linux desktop, Qt, and creative tooling.',
    aliases: ['Season of KDE', 'SoK'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Fresh Graduate'],
      degrees: ['Open to students and beginner contributors across programming & documentation'],
      summary: 'Ideal stepping stone for first-year and second-year contributors building open-source fundamentals.',
    },
    possibleOutcomes: ['Certificate & merchandise per edition', 'Upstream C++/Qt/Python contributions'],
    historicalGuidance: {
      timingLabel: 'Typically Winter / Early Year cycle',
      note: 'Verify active cohort guidelines on the Season of KDE portal.',
    },
  }),
  makeProgramEntry({
    slug: 'mlh-fellowship',
    name: 'MLH Fellowship',
    organization: 'Major League Hacking',
    hub: 'open-source',
    categoryLabel: 'Remote fellowship',
    formatNote: 'Team-based open-source & SWE tracks · Cohort selection',
    url: 'https://fellowship.mlh.io/',
    overview:
      '12-week remote fellowship pairing aspiring software engineers with mentors to contribute to major open-source and industry projects.',
    aliases: ['MLH Fellowship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'M.Sc.'],
      summary: 'Accepts international applicants including Indian university students with a qualifying code sample.',
    },
    possibleOutcomes: ['Mentored team software engineering project', 'Educational stipend where applicable'],
    historicalGuidance: {
      timingLabel: 'Spring, Summer, and Fall batches',
      note: 'Requires code sample submission and behavioral/technical interviews.',
    },
  }),
  makeProgramEntry({
    slug: 'fossee-fellowship',
    name: 'FOSSEE Summer Fellowship',
    organization: 'IIT Bombay FOSSEE',
    hub: 'open-source',
    categoryLabel: 'Academic open-source fellowship',
    formatNote: 'MOE NMEICT initiative · Screening task based',
    url: 'https://fossee.in/',
    overview:
      'National open-source scientific computing fellowship at IIT Bombay spanning Python, Scilab, OpenFOAM, eSim, and DWSIM tools.',
    aliases: ['FOSSEE Summer Fellowship', 'FOSSEE'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.', 'MCA'],
      summary: 'Selection typically relies on completing domain screening tasks published per project track.',
    },
    possibleOutcomes: ['Certificate & honorarium per fellowship rules', 'Scientific open-source portfolio'],
    historicalGuidance: {
      timingLabel: 'Typically Spring screening for May-July fellowship',
      note: 'Check individual FOSSEE project portals for current screening deadlines.',
    },
  }),
  makeProgramEntry({
    slug: 'gssoc',
    name: 'GirlScript Summer of Code',
    organization: 'GirlScript Foundation',
    hub: 'open-source',
    categoryLabel: 'Open-source community program',
    formatNote: 'Open beginner-friendly open-source sprint · Unpaid community track',
    url: 'https://gssoc.girlscript.tech/',
    overview:
      'Multi-month open-source contribution program introducing students and first-time contributors to Git workflows and collaborative repos.',
    aliases: ['GirlScript Summer of Code', 'GSSoC'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['Any college student or newcomer contributor'],
      summary: 'Accessible entry point for early-year undergraduates learning GitHub collaboration.',
    },
    possibleOutcomes: ['Merged open-source PR experience', 'Completion certificates for active contributors'],
  }),
  makeProgramEntry({
    slug: 'apache-mentoring',
    name: 'Apache Software Foundation Mentoring',
    organization: 'Apache Software Foundation',
    hub: 'open-source',
    categoryLabel: 'Open-source community governance',
    formatNote: 'Year-round mailing lists & mentored open-source contributions',
    url: 'https://community.apache.org/',
    overview:
      'Community development resources for discovering Apache Software Foundation projects, mentor lists, and upstream contributor pathways.',
    aliases: ['Apache Software Foundation', 'ASF Community'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'open_source_mentorship',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['All University Stages', 'Fresh Graduate'],
      degrees: ['Computer Science & Software Engineering disciplines'],
      summary: 'Participates regularly in Google Summer of Code and community-driven mentorship.',
    },
    possibleOutcomes: ['Upstream commit history in Apache projects', 'Preparation for GSoC and committer tracks'],
  }),

  // =========================================================================
  // 2. RESEARCH & FELLOWSHIPS (IITs, IISc, IISERs, NITs, IIITs, National Labs)
  // =========================================================================
  {
    slug: 'nptel-internships',
    name: 'NPTEL Summer/Winter Internships',
    organization: 'NPTEL',
    hub: 'research-fellowships',
    categoryLabel: 'Qualification-linked research pathway',
    formatNote: 'Course topper merit pathway · Faculty approval required',
    url: 'https://nptel.ac.in/internship',
    overview:
      'NPTEL course performance and faculty-specific selection can lead to summer or winter research internships. Check eligible course and semester rules.',
    aliases: ['NPTEL Summer/Winter Internships', 'NPTEL Internships'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.', 'MCA'],
      summary: 'Students who top or excel in eligible NPTEL proctored exams may apply for faculty-mentored internships.',
    },
    qualificationRelationship: {
      examKey: 'NPTEL',
      distinctionNote:
        'Completing or topping an NPTEL course qualifies you to apply for listed faculty openings, not an automatic seat.',
      acceptanceScope: 'Participating IIT and IISc course instructors offering summer or winter slots.',
    },
    possibleOutcomes: ['Academic research internship under IIT/IISc faculty', 'Project experience & stipend where listed'],
    historicalGuidance: {
      timingLabel: 'Biannual cycles after Jan-Apr and Jul-Oct NPTEL exam results',
      note: 'Shortlisting depends on faculty seat availability and course topper cutoffs.',
    },
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'NPTEL Internship Portal',
        url: 'https://nptel.ac.in/internship',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  {
    slug: 'isti-internships',
    name: 'India Science, Technology & Innovation Internships',
    organization: 'Government of India',
    hub: 'research-fellowships',
    categoryLabel: 'Research discovery directory',
    formatNote: 'National research directory · Confirm host institute rules',
    url: 'https://www.indiascienceandtechnology.gov.in/listingpage/internships?language=en',
    overview:
      'National research opportunity discovery directory. Confirm each current opening with its host institution.',
    aliases: ['India Science, Technology & Innovation Internships', 'ISTI Internships'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Undergraduate', 'Final Year', 'Postgraduate / PhD'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.', 'PhD'],
      summary: 'Aggregates internship notices across DST, DBT, CSIR, ICMR, and academic institutions.',
    },
    possibleOutcomes: ['Direct links to national lab and ministry research internships'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'ISTI Official Directory',
        url: 'https://www.indiascienceandtechnology.gov.in/listingpage/internships?language=en',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  {
    slug: 'iitgn-srip',
    name: 'Summer Research Internship Programme',
    organization: 'IIT Gandhinagar',
    hub: 'research-fellowships',
    categoryLabel: 'Faculty-guided research',
    formatNote: 'IIT Gandhinagar SRIP · Summer on-campus/guided track',
    url: 'https://srip.iitgn.ac.in/info/',
    overview:
      'Summer research projects with IIT Gandhinagar faculty for eligible undergraduate and master’s students.',
    aliases: ['Summer Research Internship Programme', 'IITGN SRIP'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['Early Year (2nd)', 'Pre-Final Year (3rd)', 'Master’s Students'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.', 'BA / MA'],
      summary: 'External and internal undergraduate/master’s students applying to listed IITGN faculty projects.',
    },
    possibleOutcomes: ['8-week summer research project', 'Faculty mentorship & weekly stipend if announced'],
    historicalGuidance: {
      timingLabel: 'Typically Feb-Mar applications for May-Jul projects',
      note: 'Check official SRIP portal for project list and stipend structure each season.',
    },
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'IIT Gandhinagar SRIP',
        url: 'https://srip.iitgn.ac.in/info/',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'iitb-internship',
    name: 'IIT Bombay Research Internship Award',
    organization: 'IIT Bombay',
    hub: 'research-fellowships',
    categoryLabel: 'Institute research internship',
    formatNote: 'IIT Bombay IRCC · Project-specific competitive selection',
    url: 'https://www.ircc.iitb.ac.in/IRCC-Webpage/rnd/HRMSLoginPage.jsp',
    overview:
      'Competitive four-to-six-month research internship awards at IIT Bombay matching top undergraduate and postgraduate students with faculty-led sponsored R&D projects.',
    aliases: ['IIT Bombay Research Internship', 'IITB IRCC Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'M.Sc.', 'MCA'],
      summary: 'Typically targets top academic rankers with continuous 4-6 month availability.',
    },
    possibleOutcomes: ['Faculty-supervised R&D project', 'Certificate and fixed monthly stipend per IRCC project'],
    historicalGuidance: {
      timingLabel: 'Usually opens late summer/autumn for winter-spring terms',
      note: 'Requires transcripts, project preferences, and college NOC upon selection.',
    },
  }),
  makeProgramEntry({
    slug: 'iitd-srfp',
    name: 'IIT Delhi Summer Research Fellowship Programme',
    organization: 'IIT Delhi',
    hub: 'research-fellowships',
    categoryLabel: 'Summer research fellowship',
    formatNote: 'IIT Delhi Academic/IRDC · External non-IIT students',
    url: 'https://academics.iitd.ac.in/',
    overview:
      'Summer Research Fellowship enabling undergraduate engineering and science students from non-IIT institutions to work on 8-12 week research projects at IIT Delhi.',
    aliases: ['IIT Delhi SRFP', 'IITD Summer Research Fellowship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year'],
      stageLabels: ['2nd Year Completed', 'Pre-Final Year (3rd)'],
      degrees: ['B.Tech / B.E.', 'Integrated M.Tech / M.Sc.'],
      summary: 'Strong CGPA or top percentage ranking required at home engineering/science college.',
    },
    possibleOutcomes: ['On-campus IIT Delhi research project', 'Travel and fellowship allowance as notified'],
    historicalGuidance: {
      timingLabel: 'Typically Feb-Mar application window for May-Jul stay',
      note: 'Confirm active departmental notices on the IIT Delhi academics portal.',
    },
  }),
  makeProgramEntry({
    slug: 'iitm-sfp',
    name: 'IIT Madras Summer Fellowship Programme',
    organization: 'IIT Madras',
    hub: 'research-fellowships',
    categoryLabel: 'Summer research fellowship',
    formatNote: 'IIT Madras SFP · Paid summer research exposure',
    url: 'https://sfp.iitm.ac.in/',
    overview:
      'Two-month summer fellowship designed to enhance research awareness among pre-final year engineering, science, and humanities students at IIT Madras.',
    aliases: ['IIT Madras Summer Fellowship', 'IITM SFP'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year (3rd)', '1st Year M.Sc. / MA'],
      degrees: ['B.Tech / B.E.', 'Integrated Dual Degree', 'M.Sc.', 'MA', 'MBA'],
      summary: 'Highlights academic rank, bonafide endorsement, and department-wise project preferences.',
    },
    possibleOutcomes: ['2-month IIT Madras research project', 'Stipend governed by IITM SFP notice'],
    historicalGuidance: {
      timingLabel: 'Typically opens Feb-Mar for May-Jul cohort',
      note: 'Separate portals and rules govern different engineering and science departments.',
    },
  }),
  makeProgramEntry({
    slug: 'iitk-surge',
    name: 'IIT Kanpur SURGE Research Programme',
    organization: 'IIT Kanpur',
    hub: 'research-fellowships',
    categoryLabel: 'Undergraduate research initiative',
    formatNote: 'Students-Undergraduate Research Graduate Excellence · IITK',
    url: 'https://surge.iitk.ac.in/',
    overview:
      'IIT Kanpur Summer Undergraduate Research & Graduate Excellence (SURGE) fellowship hosting domestic and international students for 8-week research training.',
    aliases: ['IIT Kanpur SURGE', 'SURGE IITK'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['Early Year (2nd)', 'Pre-Final Year (3rd)', '1st Year M.Sc.'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.', 'BA / B.Des'],
      summary: 'Accepts non-IIT students with strong academic standing and faculty recommendation letters.',
    },
    possibleOutcomes: ['8-week guided research project', 'Poster presentation & SURGE certificate'],
    historicalGuidance: {
      timingLabel: 'Typically Jan-Feb applications for May-Jul term',
      note: 'Check official SURGE guidelines for registration fees and scholarship waiver terms.',
    },
  }),
  makeProgramEntry({
    slug: 'iitkgp-research-internship',
    name: 'IIT Kharagpur Student Research Internships',
    organization: 'IIT Kharagpur',
    hub: 'research-fellowships',
    categoryLabel: 'Departmental & SRIC research',
    formatNote: 'Faculty & SRIC project portal · Departmental shortlisting',
    url: 'https://www.iitkgp.ac.in/',
    overview:
      'Short-term summer, winter, and sponsored project student internships hosted across IIT Kharagpur academic departments and centres.',
    aliases: ['IIT Kharagpur Research Internship', 'IITKGP Internship'],
    programCondition: 'unannounced',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'B.Arch', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Eligibility varies by sponsored research project and department hosting the intern.',
    },
    possibleOutcomes: ['Sponsored R&D training', 'Academic project credit or stipend where specified'],
  }),
  makeProgramEntry({
    slug: 'iitr-spark',
    name: 'IIT Roorkee SPARK Summer Internship',
    organization: 'IIT Roorkee',
    hub: 'research-fellowships',
    categoryLabel: 'Summer research internship',
    formatNote: 'Institute-wide annual summer research cohort · IIT Roorkee',
    url: 'https://spark.iitr.ac.in/',
    overview:
      'Institute-funded summer research internship program at IIT Roorkee offering weekly fellowship support for top-performing undergraduate and master’s students.',
    aliases: ['IIT Roorkee SPARK', 'SPARK IITR'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['2nd Year+', 'Pre-Final Year', 'Master’s Students'],
      degrees: ['B.Tech / B.E.', 'B.Arch', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.', 'MCA'],
      summary: 'Requires strong CGPA cutoffs and matching faculty mentor consent or project application.',
    },
    possibleOutcomes: ['6-8 week IIT Roorkee lab research', 'Weekly stipend under institute norms'],
    historicalGuidance: {
      timingLabel: 'Typically Feb-Mar intake for May-Jul stay',
      note: 'Check SPARK portal for minimum CGPA criteria by institute tier.',
    },
  }),
  makeProgramEntry({
    slug: 'iitg-internships',
    name: 'IIT Guwahati Departmental Summer Internships',
    organization: 'IIT Guwahati',
    hub: 'research-fellowships',
    categoryLabel: 'Departmental research training',
    formatNote: 'Department-wise portals (CSE, ECE, ME, Maths, Design)',
    url: 'https://www.iitg.ac.in/acad/internship/',
    overview:
      'Departmentally managed summer and winter student research internships across engineering, design, and basic sciences at IIT Guwahati.',
    aliases: ['IIT Guwahati Internships', 'IITG Summer Research'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year (3rd)', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'B.Des', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Each department publishes separate notice links, deadlines, and NOC templates.',
    },
    possibleOutcomes: ['Summer lab experience', 'Academic research mentorship & completion certificate'],
  }),
  makeProgramEntry({
    slug: 'iith-sure',
    name: 'IIT Hyderabad SURE Summer Undergraduate Research',
    organization: 'IIT Hyderabad',
    hub: 'research-fellowships',
    categoryLabel: 'Undergraduate research fellowship',
    formatNote: 'Summer Undergraduate Research Exposure · IITH',
    url: 'https://iith.ac.in/',
    overview:
      'IIT Hyderabad SURE program supporting non-IIT undergraduate and first-year M.Sc./M.A. students for one-to-two-month summer research stays.',
    aliases: ['IIT Hyderabad SURE', 'IITH SURE'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['2nd Year', 'Pre-Final Year (3rd)', '1st Year Master’s'],
      degrees: ['B.Tech / B.E.', 'B.Des', 'M.Sc.', 'MA'],
      summary: 'Open to top academic rankers from non-IIT colleges with institutional NOC.',
    },
    possibleOutcomes: ['Faculty-guided summer research', 'Honorarium / fellowship as notified'],
    historicalGuidance: {
      timingLabel: 'Typically Feb-Mar notice for May-Jul projects',
      note: 'Check IITH announcements page for the active SURE call.',
    },
  }),
  makeProgramEntry({
    slug: 'iisc-research-internships',
    name: 'IISc Research Training & Departmental Internships',
    organization: 'Indian Institute of Science (IISc Bengaluru)',
    hub: 'research-fellowships',
    categoryLabel: 'Academic research exposure',
    formatNote: 'IISc departments & centres · Faculty-specific selection',
    url: 'https://iisc.ac.in/',
    overview:
      'Summer research fellowships and departmental internship schemes across CSA, ECE, Physics, Biology, and interdisciplinary centres at IISc Bengaluru.',
    aliases: ['IISc Internships', 'IISc Summer Research'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Departments such as CSA and CeNSE run structured summer schools or direct faculty internship calls.',
    },
    possibleOutcomes: ['Research group immersion', 'Technical symposiums & lab project deliverables'],
  }),
  {
    slug: 'iiser-pune-ssp',
    name: 'Summer Student Programmes',
    organization: 'IISER Pune',
    hub: 'research-fellowships',
    categoryLabel: 'Research experience',
    formatNote: 'Official resource · Current availability not asserted',
    url: 'https://www.iiserpune.ac.in/SummerStudentProgrammes/',
    overview: 'Research projects for eligible students. Consult the current programme notice.',
    aliases: ['Summer Student Programmes', 'IISER Pune SSP'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['Undergraduate', 'Integrated Master’s', 'M.Sc.'],
      degrees: ['B.Sc.', 'BS-MS', 'B.Tech / B.E.', 'M.Sc.'],
      summary: 'Basic sciences and interdisciplinary research training for undergraduate and master’s students.',
    },
    possibleOutcomes: ['Faculty-mentored research stay in Biology, Chemistry, Physics, Maths, or Earth Science'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'IISER Pune SSP Portal',
        url: 'https://www.iiserpune.ac.in/SummerStudentProgrammes/',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'iiser-kolkata-srp',
    name: 'IISER Kolkata Summer Research Programme',
    organization: 'IISER Kolkata',
    hub: 'research-fellowships',
    categoryLabel: 'Summer science research',
    formatNote: 'IISER Kolkata · Basic sciences & interdisciplinary labs',
    url: 'https://www.iiserkol.ac.in/',
    overview:
      'Annual summer research programme giving external B.Sc., BS-MS, B.E./B.Tech, and M.Sc. students research mentorship with IISER Kolkata faculty.',
    aliases: ['IISER Kolkata SRP', 'IISER-K Summer Research'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['2nd Year+', 'Pre-Final Year', 'M.Sc. Students'],
      degrees: ['B.Sc.', 'BS-MS', 'B.Tech / B.E.', 'M.Sc.'],
      summary: 'Covers Biological, Chemical, Earth, Mathematical, and Physical Sciences.',
    },
    possibleOutcomes: ['6-8 week lab project', 'Completion certificate & research methodology training'],
  }),
  makeProgramEntry({
    slug: 'iiser-bhopal-internships',
    name: 'IISER Bhopal Summer Internship Programme',
    organization: 'IISER Bhopal',
    hub: 'research-fellowships',
    categoryLabel: 'Summer science & engineering research',
    formatNote: 'IISER Bhopal · Science, engineering & humanities',
    url: 'https://www.iiserb.ac.in/',
    overview:
      'Summer research internships spanning natural sciences, data science, EECS, chemical engineering, and economic sciences at IISER Bhopal.',
    aliases: ['IISER Bhopal Internship', 'IISERB Summer Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['2nd Year+', 'Pre-Final Year', 'Master’s Students'],
      degrees: ['B.Sc.', 'B.Tech / B.E.', 'M.Sc.', 'MA'],
      summary: 'Applicants apply against specific faculty research interests listed on the internship call.',
    },
    possibleOutcomes: ['4-8 week guided summer project', 'Certificate upon project report submission'],
  }),
  makeProgramEntry({
    slug: 'iiser-mohali-srp',
    name: 'IISER Mohali Summer Research Programme',
    organization: 'IISER Mohali',
    hub: 'research-fellowships',
    categoryLabel: 'Summer science research',
    formatNote: 'IISER Mohali · Research exposure & science academy hosts',
    url: 'https://www.iisermohali.ac.in/',
    overview:
      'Summer research opportunities for undergraduate and postgraduate science students either directly through IISER Mohali calls or Science Academies.',
    aliases: ['IISER Mohali SRP', 'IISERM Summer Research'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['Undergraduate', 'M.Sc. / BS-MS'],
      degrees: ['B.Sc.', 'M.Sc.', 'BS-MS'],
      summary: 'Focused on Biological, Chemical, Mathematical, Physical, and Earth Sciences.',
    },
    possibleOutcomes: ['Structured academic research training'],
  }),
  makeProgramEntry({
    slug: 'iiser-tvm-srp',
    name: 'IISER Thiruvananthapuram Summer Visiting Students',
    organization: 'IISER Thiruvananthapuram',
    hub: 'research-fellowships',
    categoryLabel: 'Visiting student research',
    formatNote: 'IISER TVM · Summer & winter research placements',
    url: 'https://www.iisertvm.ac.in/',
    overview:
      'Visiting Student Research Programme at IISER TVM offering 2-month intensive research stays across basic sciences and data science.',
    aliases: ['IISER TVM VSRP', 'IISER Thiruvananthapuram Summer Research'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'M.Sc. Students'],
      degrees: ['B.Sc.', 'M.Sc.', 'B.Tech / B.E.'],
      summary: 'Evaluated on academic background, statement of purpose, and faculty alignment.',
    },
    possibleOutcomes: ['2-month supervised lab research stay'],
  }),
  makeProgramEntry({
    slug: 'niser-research-internship',
    name: 'NISER Bhubaneswar Summer & Winter Project Internship',
    organization: 'NISER Bhubaneswar',
    hub: 'research-fellowships',
    categoryLabel: 'DAE-aided research training',
    formatNote: 'National Institute of Science Education and Research',
    url: 'https://www.niser.ac.in/',
    overview:
      'Short-term and long-term visiting student project internships across Biological, Chemical, Computer, Earth, Mathematical, and Physical Sciences at NISER.',
    aliases: ['NISER Internship', 'NISER Project Programme'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'M.Sc. Students'],
      degrees: ['B.Sc.', 'M.Sc.', 'Integrated M.Sc.', 'B.Tech / B.E.'],
      summary: 'Requires faculty consent, transcripts, and parent institution NOC.',
    },
    possibleOutcomes: ['DAE-aided institute research mentorship', 'Project completion certificate'],
  }),
  makeProgramEntry({
    slug: 'tifr-vsrp',
    name: 'TIFR Visiting Students Research Programme',
    organization: 'Tata Institute of Fundamental Research',
    hub: 'research-fellowships',
    categoryLabel: 'Fundamental research programme',
    formatNote: 'TIFR Mumbai & Centres · Competitive national intake',
    url: 'https://www.tifr.res.in/',
    overview:
      'Flagship summer research programme by TIFR Mumbai and affiliated centres across Astronomy, Biology, Chemistry, Computer Science, Mathematics, and Physics.',
    aliases: ['TIFR VSRP', 'Visiting Students Research Programme'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Master’s Students'],
      degrees: ['B.Sc.', 'B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Targets students expecting to enter graduate research; requires referees and transcripts.',
    },
    possibleOutcomes: ['Monthly fellowship & travel reimbursement', 'Close mentorship with TIFR scientists'],
    historicalGuidance: {
      timingLabel: 'Typically Jan-Feb applications for May-Jul cohorts',
      note: 'Check centre-specific TIFR calls including TIFR Hyderabad, NCBS, and CAM.',
    },
  }),
  {
    slug: 'icts-fellowship',
    name: 'S. N. Bhatt Memorial Excellence Fellowship',
    organization: 'ICTS-TIFR',
    hub: 'research-fellowships',
    categoryLabel: 'Summer research fellowship',
    formatNote: 'Official resource · Current availability not asserted',
    url: 'https://www.icts.res.in/academic/summer-research-program',
    overview: 'Faculty-guided research for eligible science and engineering students.',
    aliases: ['S. N. Bhatt Memorial Excellence Fellowship', 'ICTS Fellowship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['Undergraduate', 'Master’s Students'],
      degrees: ['B.Sc.', 'B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Theoretical physics, applied mathematics, and computational science research fellowship.',
    },
    possibleOutcomes: ['On-campus fellowship in Bengaluru with travel and accommodation support'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'ICTS Summer Research Portal',
        url: 'https://www.icts.res.in/academic/summer-research-program',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'jncasr-srfp',
    name: 'JNCASR Summer Research Fellowship Programme',
    organization: 'JNCASR Bengaluru',
    hub: 'research-fellowships',
    categoryLabel: 'DST autonomous institute fellowship',
    formatNote: 'Jawaharlal Nehru Centre for Advanced Scientific Research',
    url: 'https://srfp.aitchnu.tech/landing',
    overview:
      'Long-running national summer research fellowship placing undergraduate and M.Sc. students with research supervisors across India.',
    aliases: ['JNCASR SRFP', 'JNCASR Summer Research Fellowship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['1st-3rd Year UG', '1st Year M.Sc.'],
      degrees: ['B.Sc.', 'B.Tech / B.E.', 'B.Pharm', 'M.Sc.', 'MBBS'],
      summary: 'Evaluates consistent academic record across 10th, 12th, and university semesters.',
    },
    possibleOutcomes: ['2-month summer research fellowship', 'Monthly stipend and travel support'],
    historicalGuidance: {
      timingLabel: 'Typically Nov-Jan application window for Summer term',
      note: 'Highly competitive; confirm exact academic year cutoffs on JNCASR.',
    },
  }),
  makeProgramEntry({
    slug: 'isi-summer-internships',
    name: 'Indian Statistical Institute Summer Internships',
    organization: 'Indian Statistical Institute',
    hub: 'research-fellowships',
    categoryLabel: 'Statistics, CS & math research',
    formatNote: 'ISI Kolkata, Delhi, Bengaluru & Cryptology units',
    url: 'https://www.isical.ac.in/',
    overview:
      'Centre-specific summer internships across Cryptology & Security (R.C. Bose Centre), Machine Learning, Statistics, and Quantitative Economics at ISI.',
    aliases: ['ISI Internship', 'R.C. Bose Centre Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'M.Stat / M.Sc.'],
      degrees: ['B.Stat / B.Math', 'B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Requires strong mathematical, statistical, or algorithmic foundations per unit call.',
    },
    possibleOutcomes: ['Research project with ISI faculty', 'Potential conference or technical report co-authorship'],
  }),
  makeProgramEntry({
    slug: 'imsc-summer-research',
    name: 'IMSc Chennai Summer Research Programme',
    organization: 'Institute of Mathematical Sciences',
    hub: 'research-fellowships',
    categoryLabel: 'Theoretical science & CS research',
    formatNote: 'DAE-funded research institute · Theoretical focus',
    url: 'https://www.imsc.res.in/summer_research_programme',
    overview:
      'Six-week mentored summer research stay at IMSc Chennai in Theoretical Physics, Mathematics, Theoretical Computer Science, and Computational Biology.',
    aliases: ['IMSc Summer Research', 'IMSc Chennai Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'M.Sc.'],
      degrees: ['B.Sc.', 'B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Requires recommendation letters and statement of theoretical research interest.',
    },
    possibleOutcomes: ['Six-week summer research visit', 'Allowance & travel support per IMSc rules'],
  }),
  makeProgramEntry({
    slug: 'iiith-srip',
    name: 'IIIT Hyderabad Summer Research Internships',
    organization: 'IIIT Hyderabad',
    hub: 'research-fellowships',
    categoryLabel: 'AI, vision, NLP & systems labs',
    formatNote: 'Center-led labs (CVIT, LTRC, SPCRC, Robotics)',
    url: 'https://www.iiit.ac.in/',
    overview:
      'Research internships hosted by specialized IIIT Hyderabad research centres in computer vision, speech, NLP, security, and VLSI.',
    aliases: ['IIIT Hyderabad Research Internship', 'IIIT-H SRIP'],
    programCondition: 'unannounced',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Early Year (2nd)', 'Pre-Final Year', 'Final Year', 'Master’s'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'M.Sc.'],
      summary: 'Centres publish independent summer/semester internship openings and coding screenings.',
    },
    possibleOutcomes: ['Lab project collaboration', 'Publication track in ML/Systems venues'],
  }),
  makeProgramEntry({
    slug: 'iiitd-summer-research',
    name: 'IIIT Delhi Summer Research Internship',
    organization: 'IIIT Delhi',
    hub: 'research-fellowships',
    categoryLabel: 'CS, AI & computational biology',
    formatNote: 'IIIT-Delhi Academic Internship Portal',
    url: 'https://www.iiitd.ac.in/',
    overview:
      'Annual summer research internship scheme inviting external students to work with IIIT Delhi faculty on funded or academic projects.',
    aliases: ['IIIT Delhi Internship', 'IIITD Summer Research'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['2nd Year', 'Pre-Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'M.Tech / M.E.'],
      summary: 'Matches candidates directly with posted IIIT-D faculty project cards.',
    },
    possibleOutcomes: ['8-10 week research internship', 'Completion certificate & stipend where project-funded'],
  }),
  makeProgramEntry({
    slug: 'nitrkl-srip',
    name: 'NIT Rourkela Summer Research Internship',
    organization: 'NIT Rourkela',
    hub: 'research-fellowships',
    categoryLabel: 'NIT national research programme',
    formatNote: 'NITR SRIP · Cross-institution undergraduate research',
    url: 'https://www.nitrkl.ac.in/',
    overview:
      'Two-month summer internship programme at NIT Rourkela welcoming external science and engineering students across 20 academic departments.',
    aliases: ['NIT Rourkela Internship', 'NITR SRIP'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year (3rd)', '1st Year Master’s'],
      degrees: ['B.Tech / B.E.', 'B.Arch', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Applicants select departmental faculty mentors and submit institutional NOC.',
    },
    possibleOutcomes: ['Summer lab training', 'Institute hostel and fellowship support when announced'],
  }),
  makeProgramEntry({
    slug: 'nitk-research-internship',
    name: 'NITK Surathkal Student Research Projects',
    organization: 'NITK Surathkal',
    hub: 'research-fellowships',
    categoryLabel: 'NIT technical research exposure',
    formatNote: 'NITK Surathkal · Sponsored & departmental internships',
    url: 'https://www.nitk.ac.in/',
    overview:
      'Summer and project internships across engineering, coastal/ocean engineering, AI, and physical sciences departments at NITK Surathkal.',
    aliases: ['NITK Internship', 'NITK Surathkal Research'],
    programCondition: 'unannounced',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'MCA', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Check NITK Centre for System Design and departmental calls for active windows.',
    },
    possibleOutcomes: ['Hands-on engineering lab project', 'Institutional completion record'],
  }),
  {
    slug: 'science-academies-srfp',
    name: 'Science Academies Summer Research Fellowship',
    organization: 'Indian Science Academies',
    hub: 'research-fellowships',
    categoryLabel: 'Summer fellowship',
    formatNote: 'IASc · INSA · NASI joint national fellowship',
    url: 'https://www.ias.ac.in/',
    overview:
      'Joint research fellowship administered by the national science academies. Confirm the current cycle through their official announcement.',
    aliases: ['Science Academies Summer Research Fellowship', 'IASc SRFP', 'INSA SRFP'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['2nd Year+', 'Pre-Final Year', 'M.Sc. / Integrated'],
      degrees: ['B.Sc.', 'B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.', 'B.Pharm', 'MBBS'],
      summary: 'Places selected fellows across leading IITs, IISERs, IISc, CSIR, and university labs.',
    },
    possibleOutcomes: ['8-week funded summer fellowship', 'Travel & monthly subsistence fellowship'],
    historicalGuidance: {
      timingLabel: 'Typically Sep-Nov applications for May-Jul fellowships',
      note: 'Covers Mathematics, Physics, Chemistry, Life Sciences, Engineering, and Earth Sciences.',
    },
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'Indian Academy of Sciences Portal',
        url: 'https://www.ias.ac.in/',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  {
    slug: 'csir-cdri-internships',
    name: 'CSIR-CDRI Internship Portal',
    organization: 'CSIR-CDRI',
    hub: 'research-fellowships',
    categoryLabel: 'Research training',
    formatNote: 'CSIR Drug Research Institute · Skill development portal',
    url: 'https://www.cdri.res.in/SkillDevelopment_InternshipPortal',
    overview: 'Research training for general interns and eligible fellowship awardees.',
    aliases: ['CSIR-CDRI Internship Portal', 'CDRI Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'postgraduate'],
      stageLabels: ['Final Year', 'Postgraduate'],
      degrees: ['B.Pharm', 'M.Pharm', 'B.Sc.', 'M.Sc.', 'B.Tech Biotechnology'],
      summary: 'Life sciences, medicinal chemistry, and biomedical skill development internships.',
    },
    possibleOutcomes: ['Laboratory research training in pharmaceutical and life sciences'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'CSIR-CDRI Internship Portal',
        url: 'https://www.cdri.res.in/SkillDevelopment_InternshipPortal',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'csir-labs-srp',
    name: 'CSIR National Laboratories Student Internships',
    organization: 'Council of Scientific & Industrial Research',
    hub: 'research-fellowships',
    categoryLabel: 'National lab R&D training',
    formatNote: 'CSIR-NCL, CEERI, IICT, IGIB, NAL & 37 CSIR labs',
    url: 'https://www.csir.res.in/',
    overview:
      'Individual CSIR laboratories host summer research training, final-semester dissertation projects, and Jigyasa student outreach across engineering and sciences.',
    aliases: ['CSIR Internships', 'CSIR Student Project'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.', 'B.Pharm'],
      summary: 'Check individual CSIR lab websites (NCL Pune, IGIB Delhi, NAL Bengaluru, CEERI Pilani) for local calls.',
    },
    possibleOutcomes: ['Applied national lab project or M.Sc./B.Tech dissertation'],
  }),

  // =========================================================================
  // 3. ISRO, NATIONAL LABS & GOVERNMENT INTERNSHIP SCHEMES
  // =========================================================================
  {
    slug: 'aicte-internships',
    name: 'AICTE Internship Portal',
    organization: 'AICTE',
    hub: 'internships',
    categoryLabel: 'Academic internship portal',
    formatNote: 'Discovery platform · Host organizations set terms',
    url: 'https://internship.aicte-india.org/internships',
    overview:
      'National student internship discovery portal where verified host organizations publish their own terms.',
    aliases: ['AICTE Internship Portal'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'Diploma', 'BCA', 'B.Sc.', 'MCA'],
      summary: 'Broad student portal spanning Smart Cities, Tulip, public ministries, and private partners.',
    },
    possibleOutcomes: ['Academic credit-compatible internships', 'Stipend varies strictly by host posting'],
    preparation: [
      'Explore hosts',
      'Verify internship terms',
      'Prepare profile',
      'Apply to relevant listing',
    ],
    stepDetails: [
      {
        label: 'Explore hosts',
        detail: 'Filter public sector, municipal, startup, and virtual internship tracks.',
      },
      {
        label: 'Verify internship terms',
        detail: 'Confirm stipend, duration, mode, and academic credit compatibility.',
      },
      {
        label: 'Prepare profile',
        detail: 'Keep institutional email, resume, and project portfolio links accurate.',
      },
      {
        label: 'Apply to relevant listing',
        detail: 'Submit applications directly through the official AICTE portal.',
      },
    ],
    resources: [
      {
        label: 'AICTE Internship Portal',
        url: 'https://internship.aicte-india.org/',
        note: 'Official AICTE internship registry and student registration portal.',
      },
    ],
  },
  {
    slug: 'isro-internship',
    name: 'ISRO Internship and Student Project Trainee',
    organization: 'ISRO',
    hub: 'internships',
    categoryLabel: 'Research and academic projects',
    formatNote: 'Centre-specific intake (VSSC, URSC, SAC, NRSC, SDSC)',
    url: 'https://www.isro.gov.in/Internship.html',
    overview:
      'Centre-specific summer, winter and project training opportunities. Check the host centre’s current conditions.',
    aliases: ['ISRO Internship and Student Project Trainee', 'ISRO Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Undergraduate (6th sem+)', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.E. / M.Tech', 'M.Sc.', 'Integrated M.Sc.'],
      summary: 'Typically requires Indian citizenship, minimum 60% or 6.32 CGPA, and institutional NOC.',
    },
    possibleOutcomes: ['Unpaid space-technology project training at ISRO centres', 'Completion certificate'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'ISRO Internship Page',
        url: 'https://www.isro.gov.in/Internship.html',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  {
    slug: 'iirs-internship',
    name: 'IIRS External Student Internship',
    organization: 'ISRO IIRS',
    hub: 'research-fellowships',
    categoryLabel: 'Remote sensing research training',
    formatNote: 'Indian Institute of Remote Sensing · Dehradun',
    url: 'https://www.iirs.gov.in/content/external-student-internship/',
    overview:
      'Research and project training in remote sensing and related disciplines; eligibility and dates depend on official notices.',
    aliases: ['IIRS External Student Internship', 'ISRO IIRS Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'postgraduate'],
      stageLabels: ['Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'M.Sc.', 'MCA'],
      summary: 'For geospatial, remote sensing, GIS, and earth-observation thesis or project students.',
    },
    possibleOutcomes: ['Supervised geospatial research project at IIRS Dehradun'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'ISRO IIRS Internship',
        url: 'https://www.iirs.gov.in/content/external-student-internship/',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'drdo-student-internship',
    name: 'DRDO Student Internship & Project Training',
    organization: 'Defence Research & Development Organisation',
    hub: 'internships',
    categoryLabel: 'National lab internship',
    formatNote: 'DRDO labs & establishments · Paid/unpaid scheme per notice',
    url: 'https://www.drdo.gov.in/drdo/en/offerings/career-opportunities/apprenticeship-internship-for-students',
    overview:
      'Student project training and paid internship notices published by individual DRDO laboratories across engineering, defence tech, AI, and materials science.',
    aliases: ['DRDO Internship', 'DRDO Paid Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Lab-specific notices (e.g., SSPL, CAIR, DMRL, IRDE) define CGPA minimums, NOC rules, and stipend availability.',
    },
    possibleOutcomes: ['Hands-on defence R&D project training', 'Monthly stipend where explicitly notified'],
  }),
  makeProgramEntry({
    slug: 'barc-student-projects',
    name: 'BARC Student Practical Training & Project Scheme',
    organization: 'Bhabha Atomic Research Centre',
    hub: 'internships',
    categoryLabel: 'National nuclear & science lab',
    formatNote: 'DAE / BARC Trombay · Short-term & semester projects',
    url: 'https://www.barc.gov.in/student/student_pt.html',
    overview:
      'Practical training and academic dissertation project opportunities at BARC for engineering and M.Sc. students endorsed by their university.',
    aliases: ['BARC Practical Training', 'BARC Student Project'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Requires formal institutional forwarding and security clearance guidelines.',
    },
    possibleOutcomes: ['Supervised technical training at BARC divisions'],
  }),
  {
    slug: 'moef-internships',
    name: 'MoEFCC Internship Scheme',
    organization: 'Ministry of Environment, Forest and Climate Change',
    hub: 'internships',
    categoryLabel: 'Government internship scheme',
    formatNote: 'Central Ministry Scheme · Summer & winter terms',
    url: 'https://www.portals.moef.gov.in/internship/eligibility',
    overview:
      'Summer and winter internship scheme with official eligibility and application instructions.',
    aliases: ['MoEFCC Internship Scheme', 'MoEFCC Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'postgraduate'],
      stageLabels: ['Final Year', 'Postgraduate'],
      degrees: ['M.Sc.', 'M.Tech / M.E.', 'Integrated PG', 'LLB/LLM'],
      summary: 'Environment, climate policy, forestry, and engineering sustainability policy internships.',
    },
    possibleOutcomes: ['Ministry policy internship & stipend per scheme notification'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'MoEFCC Internship Portal',
        url: 'https://www.portals.moef.gov.in/internship/eligibility',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'niti-aayog-internship',
    name: 'NITI Aayog Internship Scheme',
    organization: 'NITI Aayog',
    hub: 'internships',
    categoryLabel: 'Public policy & data internship',
    formatNote: 'Monthly rolling window (1st-10th) · Unpaid central ministry track',
    url: 'https://www.niti.gov.in/internship',
    overview:
      'Public policy, economics, data analytics, and governance internships at NITI Aayog verticals in New Delhi for undergraduate, postgraduate, and PhD students.',
    aliases: ['NITI Aayog Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['UG (4th sem+)', 'Final Year', 'Fresh Graduate', 'Postgraduate / PhD'],
      degrees: ['B.Tech / B.E.', 'BA / B.Sc.', 'M.Sc.', 'MA', 'MBA', 'PhD'],
      summary: 'Requires specific percentage marks cutoffs in Class 12 / UG and NOC from home institution.',
    },
    possibleOutcomes: ['6-week to 6-month policy internship certificate (unpaid)'],
    historicalGuidance: {
      timingLabel: 'Usually opens 1st to 10th of each month',
      note: 'Confirm active monthly window and vertical selection rules on the NITI Aayog portal.',
    },
  }),
  makeProgramEntry({
    slug: 'rbi-summer-placement',
    name: 'RBI Summer Placement Scheme',
    organization: 'Reserve Bank of India',
    hub: 'internships',
    categoryLabel: 'Central bank summer internship',
    formatNote: 'RBI Central Office & Regional Offices · PG/Management/Law/Data',
    url: 'https://opportunities.rbi.org.in/',
    overview:
      'Summer placement scheme offering postgraduate students in economics, finance, banking, law, and statistics practical exposure inside the Reserve Bank of India.',
    aliases: ['RBI Summer Placement'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['postgraduate'],
      stageLabels: ['Postgraduate Students'],
      degrees: ['M.A. / M.Sc. (Economics/Stats)', 'MBA / PGDM', 'LLB (5-year)', 'M.Tech Data Science'],
      summary: 'Accepts domestic and eligible foreign students pursuing specified postgraduate programmes.',
    },
    possibleOutcomes: ['3-month central banking research project', 'Monthly stipend per RBI circular'],
    historicalGuidance: {
      timingLabel: 'Typically Sep-Dec applications for Apr-Jul internship',
      note: 'Check official RBI Opportunities circulars for exact dates.',
    },
  }),
  makeProgramEntry({
    slug: 'meity-digital-india-internship',
    name: 'MeitY Digital India Internship Scheme',
    organization: 'Ministry of Electronics and Information Technology',
    hub: 'government-tech',
    categoryLabel: 'Digital governance internship',
    formatNote: 'MeitY & Digital India Divisions · Tech & Cyber Policy',
    url: 'https://www.meity.gov.in/',
    overview:
      'Structured internships across e-governance, cybersecurity, AI policy, blockchain, and digital infrastructure divisions under MeitY.',
    aliases: ['Digital India Internship', 'MeitY Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'MCA', 'M.Sc. IT', 'LLB'],
      summary: 'Requires minimum 60% marks in the latest semester and institutional recommendation.',
    },
    possibleOutcomes: ['2-3 month government tech internship', 'Stipend and certificate when active'],
  }),
  makeProgramEntry({
    slug: 'dpiit-internship',
    name: 'DPIIT Internship Scheme',
    organization: 'Department for Promotion of Industry and Internal Trade',
    hub: 'internships',
    categoryLabel: 'Industrial policy & startup internship',
    formatNote: 'Ministry of Commerce & Industry · Continuous cycles',
    url: 'https://dpiit.gov.in/',
    overview:
      'Internship scheme for engineering, management, law, and economics students to work on Startup India, IPR, and industrial logistics initiatives.',
    aliases: ['DPIIT Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'MBA', 'Economics', 'Law'],
      summary: 'Open year-round in periodic batches with minimum duration of 1 to 3 months.',
    },
    possibleOutcomes: ['Stipendiary central ministry internship certificate'],
  }),
  makeProgramEntry({
    slug: 'mea-internship',
    name: 'Ministry of External Affairs Internship',
    organization: 'Ministry of External Affairs',
    hub: 'internships',
    categoryLabel: 'Foreign policy & governance internship',
    formatNote: 'MEA New Delhi · Term-based cohorts',
    url: 'https://internship.mea.gov.in/',
    overview:
      'Central government internship introducing Indian graduates and final-year undergraduates to foreign policy research, multilateral divisions, and public diplomacy.',
    aliases: ['MEA Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Final Year', 'Fresh Graduate', 'Postgraduate'],
      degrees: ['Any recognized graduate or final-year undergraduate degree'],
      summary: 'Age cap of 25 years and Indian citizenship usually apply per MEA guidelines.',
    },
    possibleOutcomes: ['Honorarium & MEA internship certificate (1-3 months)'],
  }),

  // =========================================================================
  // 4. STUDENT DEVELOPER & LEADERSHIP PROGRAMS
  // =========================================================================
  {
    slug: 'cloud-arcade',
    name: 'Google Cloud Arcade',
    organization: 'Google Cloud',
    hub: 'developer-programs',
    categoryLabel: 'Cloud skill sprint',
    formatNote: 'Hands-on lab learning · Edition-specific rules',
    url: 'https://www.cloudskillsboost.google/',
    overview:
      'Hands-on cloud learning sprints and skill badge challenges with edition-specific rules.',
    aliases: ['Google Cloud Arcade', 'Cloud Arcade'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'student_developer_program',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['Open to students and developers learning Google Cloud'],
      summary: 'Beginner-accessible monthly cloud labs; learning milestone only, not direct hiring.',
    },
    possibleOutcomes: ['Verifiable Google Cloud skill badges', 'Edition-dependent milestone rewards'],
    preparation: [
      'Explore learning paths',
      'Practice cloud labs',
      'Read current rules',
      'Track completed tasks',
    ],
    stepDetails: [
      {
        label: 'Explore learning paths',
        detail: 'Review foundational cloud, Kubernetes, data, and AI lab tracks.',
      },
      {
        label: 'Practice cloud labs',
        detail: 'Complete guided hands-on quests and verify public badge profiles.',
      },
      {
        label: 'Read current rules',
        detail: 'Check edition-specific point rules and regional eligibility terms.',
      },
      {
        label: 'Track completed tasks',
        detail: 'Log verified skill badges before official edition cutoff dates.',
      },
    ],
    resources: [
      {
        label: 'Google Cloud Skills Boost',
        url: 'https://www.cloudskillsboost.google/',
        note: 'Official hands-on labs, skill badges, and Arcade edition announcements.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'gdg-on-campus',
    name: 'Google Developer Groups on Campus',
    organization: 'Google Developers',
    hub: 'developer-programs',
    categoryLabel: 'Campus developer community',
    formatNote: 'Peer-led campus technical chapters · Lead & organizer roles',
    url: 'https://developers.google.com/community/gdg',
    overview:
      'University-based developer communities organizing study jams, Solution Challenge prep, and peer technical workshops with Google Developer support.',
    aliases: ['GDG on Campus', 'GDSC'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'student_developer_program',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['All university undergraduate and graduate tech students'],
      summary: 'Organizer applications typically target students with at least one full academic year remaining.',
    },
    possibleOutcomes: ['Campus technical leadership', 'Event mentoring & community network'],
  }),
  makeProgramEntry({
    slug: 'github-campus-experts',
    name: 'GitHub Campus Experts & Education Pack',
    organization: 'GitHub',
    hub: 'developer-programs',
    categoryLabel: 'Student developer leadership',
    formatNote: 'Campus community training + Student Developer Pack tools',
    url: 'https://education.github.com/experts',
    overview:
      'GitHub leadership training supporting student community builders alongside the GitHub Student Developer Pack providing free pro developer tooling.',
    aliases: ['GitHub Campus Experts', 'GitHub Student Developer Pack'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'student_developer_program',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['Verified enrolled college students with institutional ID or email'],
      summary: 'Student Pack is accessible immediately upon verification; Campus Experts runs biannual intakes.',
    },
    possibleOutcomes: ['Community leadership training', 'Free cloud/dev tools via Student Developer Pack'],
  }),
  makeProgramEntry({
    slug: 'microsoft-learn-student-ambassadors',
    name: 'Microsoft Learn Student Ambassadors',
    organization: 'Microsoft',
    hub: 'developer-programs',
    categoryLabel: 'Student ambassador program',
    formatNote: 'Community program · Not Microsoft employment',
    url: 'https://studentambassadors.microsoft.com/',
    overview:
      'Global student leadership community empowering college ambassadors to host cloud, AI, and engineering workshops while gaining technical mentorship.',
    aliases: ['MLSA', 'Microsoft Learn Student Ambassadors'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'student_developer_program',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['Full-time enrolled university students globally (16+ years)'],
      summary: 'Progressed through Alpha, Beta, and Gold community contribution milestones.',
    },
    possibleOutcomes: ['Azure credits & certification exam vouchers', 'Global peer mentor network'],
  }),
  makeProgramEntry({
    slug: 'aws-cloud-clubs',
    name: 'AWS Educate & AWS Cloud Clubs',
    organization: 'Amazon Web Services',
    hub: 'developer-programs',
    categoryLabel: 'Cloud learning & campus clubs',
    formatNote: 'Free cloud training labs & peer-led student clubs',
    url: 'https://aws.amazon.com/education/awseducate/',
    overview:
      'Self-paced AWS Educate labs and peer-led AWS Cloud Clubs giving university students hands-on cloud computing practice and community leadership.',
    aliases: ['AWS Educate', 'AWS Cloud Clubs'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'student_developer_program',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['Open to university learners and post-secondary students'],
      summary: 'Cloud Club Captain applications typically recruit students aged 18-28 with cloud workshop plans.',
    },
    possibleOutcomes: ['AWS Educate badges', 'Student community leadership & technical speaker growth'],
  }),
  makeProgramEntry({
    slug: 'ibm-skillsbuild',
    name: 'IBM SkillsBuild Student Credentials',
    organization: 'IBM',
    hub: 'developer-programs',
    categoryLabel: 'Industry cloud & AI learning',
    formatNote: 'Free digital credentials & AICTE-aligned learning tracks',
    url: 'https://skillsbuild.org/',
    overview:
      'Structured vendor learning platform covering AI fundamentals, cybersecurity, data analytics, and enterprise design thinking with digital badges.',
    aliases: ['IBM SkillsBuild'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'training_coursework',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['All university and polytechnic students'],
      summary: 'Also underpins joint summer cohorts via CSRBOX and AICTE EduSkills.',
    },
    possibleOutcomes: ['IBM digital credentials', 'Applied cloud & AI project badges'],
  }),
  makeProgramEntry({
    slug: 'cisco-netacad',
    name: 'Cisco Networking Academy',
    organization: 'Cisco',
    hub: 'developer-programs',
    categoryLabel: 'Networking & cybersecurity coursework',
    formatNote: 'Self-paced & college-partnered technical curriculum',
    url: 'https://www.netacad.com/',
    overview:
      'Free foundational and intermediate curriculum in computer networking, Packet Tracer labs, Linux, Python, and cybersecurity defense.',
    aliases: ['Cisco NetAcad', 'Networking Academy'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'training_coursework',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'Diploma', 'BCA', 'B.Sc.', 'MCA'],
      summary: 'Open to self-paced learners and partner colleges.',
    },
    possibleOutcomes: ['NetAcad digital badges & CCNA/CyberOps exam readiness'],
  }),
  makeProgramEntry({
    slug: 'oracle-academy',
    name: 'Oracle Academy Student Curriculum',
    organization: 'Oracle',
    hub: 'developer-programs',
    categoryLabel: 'Database, Java & cloud academy',
    formatNote: 'Institutional education program · Java & SQL tracks',
    url: 'https://academy.oracle.com/',
    overview:
      'Academic computing curriculum providing member institutions with Oracle Cloud, SQL database, and Java Foundations learning resources.',
    aliases: ['Oracle Academy'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'training_coursework',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['Computer Science, IT, BCA, MCA & Engineering students'],
      summary: 'Accessed primarily through faculty-registered educational member colleges.',
    },
    possibleOutcomes: ['Structured Java & SQL lab curriculum', 'OCI/Java certification preparation'],
  }),
  makeProgramEntry({
    slug: 'red-hat-academy',
    name: 'Red Hat Academy',
    organization: 'Red Hat',
    hub: 'developer-programs',
    categoryLabel: 'Linux & container curriculum',
    formatNote: 'University partner program · RHCSA & OpenShift labs',
    url: 'https://www.redhat.com/en/services/training/red-hat-academy',
    overview:
      'Bridges academic Linux administration, Ansible automation, and OpenShift container education with enterprise open-source standards.',
    aliases: ['Red Hat Academy'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'training_coursework',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['Engineering, Diploma, BCA & MCA students at partner campuses'],
      summary: 'Check campus enrollment with Red Hat Academy institutional coordinators.',
    },
    possibleOutcomes: ['Enterprise Linux labs', 'Discounted certification exam readiness'],
  }),

  // =========================================================================
  // 5. QUALIFICATION-BASED RECRUITMENT & RESEARCH PATHWAYS
  // =========================================================================
  {
    slug: 'tcs-ion-nqt',
    name: 'TCS iON NQT',
    organization: 'TCS iON',
    hub: 'exam-to-career',
    categoryLabel: 'Score-based assessment',
    formatNote: 'Portable scorecard · Separate from direct TCS hiring',
    url: 'https://www.tcsion.com/hub/national-qualifier-test/',
    overview:
      'Standardized assessment scorecard used by participating employers; employer shortlisting is separate.',
    aliases: ['TCS iON NQT', 'iON NQT'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'qualification_portal',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'M.Sc.', 'B.Com / BBA / BA'],
      summary: 'Standardized paid/proctored NQT variants for UG/PG students and freshers up to 2 years experience.',
    },
    qualificationRelationship: {
      examKey: 'TCS iON NQT',
      distinctionNote:
        'TCS iON NQT is an independent multi-employer scorecard and includes its account-based Job Listing Portal; it is NOT a direct TCS recruitment drive and does not guarantee offers.',
      acceptanceScope: 'External partner employers and TCS iON Job Listing Portal openings.',
    },
    possibleOutcomes: ['2-year NQT scorecard', 'Access to TCS iON NQT Job Listing Portal'],
    preparation: [
      'Check test format',
      'Practice assessments',
      'Review score validity',
      'Find accepting employers',
    ],
    stepDetails: [
      {
        label: 'Check test format',
        detail: 'Confirm cognitive, programming, and subject sections on the current syllabus.',
      },
      {
        label: 'Practice assessments',
        detail: 'Rehearse timed numerical, logical, and coding questions cleanly.',
      },
      {
        label: 'Review score validity',
        detail: 'Check published scorecard validity and employer acceptance terms.',
      },
      {
        label: 'Find accepting employers',
        detail: 'Candidates who have appeared for TCS iON NQT can also access its account-based Job Listing Portal; employer eligibility and shortlisting remain separate from direct TCS drives.',
      },
    ],
    resources: [
      {
        label: 'TCS iON NQT Official Hub',
        url: 'https://www.tcsion.com/hub/national-qualifier-test/',
        note: 'Official test specifications, variants, and score-based job board rules.',
      },
    ],
  },
  {
    slug: 'tcs-direct-nqt',
    name: 'TCS All India NQT Hiring',
    organization: 'Tata Consultancy Services',
    hub: 'exam-to-career',
    categoryLabel: 'Direct employer recruitment, separate from TCS iON score portal',
    formatNote: 'Official TCS hiring drive · Separate from TCS iON NQT',
    url: 'https://www.tcs.com/careers/india/tcs-all-india-nqt-hiring',
    overview:
      'Direct TCS recruitment drive; batch, degree and application conditions are specific to each official notice.',
    aliases: ['TCS All India NQT Hiring', 'TCS NQT Direct'],
    programCondition: 'unannounced',
    outcomeClassification: 'direct_employer_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate'],
      stageLabels: ['Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'MCA', 'M.Sc.'],
      summary: 'Governed strictly by TCS batch, minimum percentage/CGPA, gap, and backlog limits per official drive notice.',
    },
    qualificationRelationship: {
      examKey: 'TCS NQT',
      distinctionNote:
        'Dedicated TCS company hiring drive (Ninja / Digital / Prime tracks) separate from the multi-employer TCS iON NQT scorecard portal.',
      acceptanceScope: 'Direct TCS India early-career hiring cohorts only.',
    },
    possibleOutcomes: ['Shortlist to direct TCS technical & HR interviews (Ninja, Digital, or Prime)'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'TCS India Direct NQT Hiring',
        url: 'https://www.tcs.com/careers/india/tcs-all-india-nqt-hiring',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'gate-psu-research',
    name: 'GATE Score Pathways (PSUs, Labs & M.Tech Research)',
    organization: 'IISc & Participating IITs (GATE)',
    hub: 'exam-to-career',
    categoryLabel: 'National qualification gateway',
    formatNote: '3-year valid GATE scorecard · Separate PSU & institute portals',
    url: 'https://gate.iitk.ac.in/',
    overview:
      'Valid national GATE paper scores unlock shortlisting for Maharatna/Navratna PSUs, DRDO RAC, BARC, COAP M.Tech/MS admissions, and MoE assistantships.',
    aliases: ['GATE', 'GATE PSU Recruitment', 'COAP M.Tech'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'qualification_portal',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Pre-Final Year (3rd)', 'Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'B.Arch', 'M.Sc.', 'MCA', 'M.Tech / M.E.'],
      summary: 'Eligible 3rd-year students and graduates can appear; individual PSUs apply distinct graduation & age limits.',
    },
    qualificationRelationship: {
      examKey: 'GATE',
      distinctionNote:
        'Qualifying GATE alone does not grant a PSU job or IIT seat; candidates must apply separately on PSU portals, RAC, BARC, or COAP.',
      acceptanceScope: 'POWERGRID, NTPC, ONGC, IOCL, HPCL, GAIL, DRDO RAC, BARC, and IIT/IISc research admissions.',
    },
    possibleOutcomes: ['PSU Engineer Trainee shortlisting', 'DRDO/BARC scientific recruitment calls', 'IIT/IISc M.Tech/MS/PhD admissions'],
    historicalGuidance: {
      timingLabel: 'Annual Feb exam · PSU & COAP applications typically Mar-Jun',
      note: 'Verify each organization’s accepted GATE paper code and year rule before applying.',
    },
  }),
  {
    slug: 'barc-oces-dgfs',
    name: 'BARC OCES and DGFS',
    organization: 'BARC',
    hub: 'exam-to-career',
    categoryLabel: 'Scientific officer training and selection',
    formatNote: 'DAE Scientific Officer · Online test or GATE shortlist',
    url: 'https://www.barc.gov.in/careers/officers.html',
    overview:
      'Scientific officer training and graduate fellowship routes, with cycle-specific selection and discipline requirements.',
    aliases: ['BARC OCES and DGFS', 'BARC OCES', 'BARC DGFS'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'qualification_portal',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Final Year', 'Fresh Graduate', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Supports two parallel screening modes: BARC Online Examination or valid GATE score in approved disciplines.',
    },
    qualificationRelationship: {
      examKey: 'GATE',
      distinctionNote: 'Candidates can screen via either GATE score or the dedicated BARC Online Test; final selection is by BARC interview.',
      acceptanceScope: 'BARC Training Schools (OCES) and sponsored M.Tech/M.Chem.Engg at IITs/ICT (DGFS).',
    },
    possibleOutcomes: ['1-year OCES training with stipend leading to Scientific Officer C posting', 'Sponsored DGFS M.Tech fellowship'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'BARC Scientific Officer Recruitment',
        url: 'https://www.barc.gov.in/careers/officers.html',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'drdo-rac-scientist',
    name: 'DRDO RAC Scientist Recruitment',
    organization: 'DRDO Recruitment & Assessment Centre',
    hub: 'government-tech',
    categoryLabel: 'Defence R&D GATE recruitment',
    formatNote: 'RAC Portal · GATE score & written/interview screening',
    url: 'https://rac.gov.in/',
    overview:
      'Recruitment of Scientist "B" officers across DRDO and partner defence establishments using valid GATE scores, NET scores, and RAC technical interviews.',
    aliases: ['DRDO RAC', 'DRDO Scientist B'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'qualification_portal',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Final Year (where specified)', 'Fresh Graduate', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Check active RAC advertisement for exact engineering/science disciplines, GATE year validity, and age limit.',
    },
    qualificationRelationship: {
      examKey: 'GATE',
      distinctionNote: 'GATE rank shortlists candidates for descriptive test and/or personal interview; no automatic appointment.',
      acceptanceScope: 'DRDO, ADA, and DST scientist recruitment notices published on RAC.',
    },
    possibleOutcomes: ['Scientist "B" Group A Gazetted R&D appointment'],
  }),
  {
    slug: 'powergrid-recruitment',
    name: 'POWERGRID Recruitment',
    organization: 'POWERGRID',
    hub: 'government-tech',
    categoryLabel: 'Public-sector recruitment directory',
    formatNote: 'Maharatna PSU · Executive Trainee & GATE pathways',
    url: 'https://powergrid.in/en/job-opportunities',
    overview:
      'Official recruitment notices, including selected GATE-linked and other recruitment pathways. Check individual advertisement.',
    aliases: ['POWERGRID Recruitment', 'PGCIL Engineer Trainee'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'direct_employer_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate'],
      stageLabels: ['Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E. (Electrical, Electronics, Civil, Computer Science)'],
      summary: 'Requires corresponding valid GATE paper score as declared in each PGCIL advertisement.',
    },
    qualificationRelationship: {
      examKey: 'GATE',
      distinctionNote: 'POWERGRID sets discipline-specific GATE cutoffs, GD, and interview weightage per notice.',
      acceptanceScope: 'POWERGRID Executive Trainee and Diploma Trainee cohorts.',
    },
    possibleOutcomes: ['Executive Trainee induction in Maharatna power transmission PSU'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'POWERGRID Job Opportunities',
        url: 'https://powergrid.in/en/job-opportunities',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'csir-net-jrf',
    name: 'CSIR NET Research Fellowship Pathway',
    organization: 'CSIR-HRDG & NTA',
    hub: 'research-fellowships',
    categoryLabel: 'National research fellowship exam',
    formatNote: 'Science & engineering JRF/PhD eligibility · Biannual exam',
    url: 'https://csirhrdg.res.in/',
    overview:
      'National qualification enabling Junior Research Fellowship (JRF) funding, PhD admission, and Assistant Professor eligibility in Chemical, Earth, Life, Mathematical, and Physical Sciences.',
    aliases: ['CSIR NET', 'CSIR JRF', 'CSIR UGC NET'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Final Year Integrated', 'M.Sc. / B.Tech (4-year)', 'Postgraduate'],
      degrees: ['M.Sc.', 'Integrated BS-MS', 'B.Tech / B.E.', 'B.Pharm'],
      summary: 'Result-awaited candidates may apply under provisional eligibility rules stated in the information bulletin.',
    },
    qualificationRelationship: {
      examKey: 'CSIR NET',
      distinctionNote: 'Awarding JRF requires joining a recognized PhD/research host institution within the fellowship validity window.',
      acceptanceScope: 'IITs, IISERs, CSIR labs, Central Universities, and research institutes nationwide.',
    },
    possibleOutcomes: ['Funded JRF/SRF monthly fellowship', 'PhD and Lecturer eligibility'],
    historicalGuidance: {
      timingLabel: 'Biannual cycles (typically June and December)',
      note: 'Confirm NTA exam portal registration and CSIR-HRDG fellowship activation norms.',
    },
  }),
  makeProgramEntry({
    slug: 'ugc-net-jrf',
    name: 'UGC NET & Junior Research Fellowship',
    organization: 'University Grants Commission & NTA',
    hub: 'research-fellowships',
    categoryLabel: 'National research & lectureship qualification',
    formatNote: '80+ subjects · Computer Science, Commerce, Humanities & Law',
    url: 'https://www.ugcnetonline.in/',
    overview:
      'National eligibility examination for Junior Research Fellowship (JRF), PhD admissions across Indian universities, and Assistant Professor appointments.',
    aliases: ['UGC NET', 'UGC NET JRF'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Postgraduate', '4-Year UG (per UGC PhD rules)', 'Fresh Graduate'],
      degrees: ['MCA', 'M.Sc.', 'MA', 'M.Com', 'LLM', '4-year UG Honours (for PhD/JRF where eligible)'],
      summary: 'Covers Computer Science & Applications alongside 80+ academic subjects.',
    },
    qualificationRelationship: {
      examKey: 'UGC NET',
      distinctionNote: 'JRF fellowship activates only after confirmed PhD admission and institutional verification; score alone does not assure admission.',
      acceptanceScope: 'UGC-recognized Central, State, Deemed, and Private Universities plus PSU research roles where notified.',
    },
    possibleOutcomes: ['Monthly JRF research fellowship', 'PhD score eligibility & Assistant Professor qualification'],
    historicalGuidance: {
      timingLabel: 'Biannual sessions (typically June and December)',
      note: 'Check official UGC NET bulletins for 4-year UG vs Master’s score rules.',
    },
  }),
  makeProgramEntry({
    slug: 'icmr-jrf-fellowship',
    name: 'ICMR / DHR Biomedical Research Fellowships',
    organization: 'Indian Council of Medical Research',
    hub: 'research-fellowships',
    categoryLabel: 'Biomedical & life sciences fellowship',
    formatNote: 'National biomedical PhD & research fellowship portal',
    url: 'https://www.icmr.gov.in/',
    overview:
      'Doctoral, post-doctoral, and short-term studentship (STS) biomedical research schemes coordinated by ICMR across medical and life-science institutes.',
    aliases: ['ICMR JRF', 'ICMR STS'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['UG Medical/Dental (STS)', 'Postgraduate (JRF)'],
      degrees: ['M.Sc. Life Sciences', 'MBBS', 'BDS', 'M.Pharm', 'M.Tech Biotech'],
      summary: 'Short Term Studentship supports MBBS/BDS undergraduates; JRF funds life-sciences and social-science PhDs.',
    },
    possibleOutcomes: ['Biomedical research studentship or doctoral fellowship'],
  }),

  // =========================================================================
  // 6. CORPORATE HIRING COMPETITIONS & NATIONAL HACKATHONS
  // =========================================================================
  {
    slug: 'sih',
    name: 'Smart India Hackathon',
    organization: 'Smart India Hackathon',
    hub: 'hackathons',
    categoryLabel: 'National hackathon',
    formatNote: 'Institutional team nomination · Edition-specific themes',
    url: 'https://www.sih.gov.in/',
    overview:
      'Nationwide innovation hackathon with ministry problem statements and institutional team rules.',
    aliases: ['Smart India Hackathon', 'SIH'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'M.Tech / M.E.', 'B.Des'],
      summary: 'Teams of 6 (with mandatory diversity rule) nominated through college SPOC internal hackathons.',
    },
    possibleOutcomes: ['Cash prizes per problem statement', 'Ministry deployment evaluation & internship opportunities'],
    preparation: [
      'Review problem statements',
      'Check team rules',
      'Build a prototype',
      'Prepare a demonstration',
    ],
    stepDetails: [
      {
        label: 'Review problem statements',
        detail: 'Inspect software and hardware statements published by participating ministries.',
      },
      {
        label: 'Check team rules',
        detail: 'Confirm team size, diversity clauses, and college SPOC nomination rules.',
      },
      {
        label: 'Build a prototype',
        detail: 'Validate architecture feasibility and working end-to-end user flows.',
      },
      {
        label: 'Prepare a demonstration',
        detail: 'Structure crisp architecture slides and a reliable live demo script.',
      },
    ],
    resources: [
      {
        label: 'Smart India Hackathon Portal',
        url: 'https://www.sih.gov.in/',
        note: 'Official problem statement repository, SPOC guidelines, and edition rules.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'tcs-codevita',
    name: 'TCS CodeVita Global Coding Contest',
    organization: 'Tata Consultancy Services',
    hub: 'hackathons',
    categoryLabel: 'Global coding hiring challenge',
    formatNote: 'Individual competitive programming · Top-ranker interview track',
    url: 'https://codevita.tcsapps.com/',
    overview:
      'Annual global algorithmic coding competition hosted by TCS where top-ranked eligible graduating students are invited for technical interviews.',
    aliases: ['TCS CodeVita', 'CodeVita'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Check each season’s eligible graduation years for hiring interviews versus open coding participation.',
    },
    possibleOutcomes: ['Cash prizes for global top 3', 'Potential TCS interview shortlist for eligible graduating batches'],
  }),
  makeProgramEntry({
    slug: 'infosys-hackwithinfy',
    name: 'Infosys HackWithInfy',
    organization: 'Infosys',
    hub: 'hackathons',
    categoryLabel: 'Campus hiring competition',
    formatNote: 'Final-year / pre-final engineering coding & team hackathon',
    url: 'https://www.infosys.com/careers/hackwithinfy.html',
    overview:
      'National engineering coding competition offering top participants pre-placement interviews for Specialist Programmer and Digital Specialist Engineer roles at Infosys.',
    aliases: ['HackWithInfy', 'Infosys HackWithInfy'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year'],
      stageLabels: ['Pre-Final Year (entering final year)', 'Final Year'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'Integrated M.Tech'],
      summary: 'Strictly scoped to declared graduating batches per season notice.',
    },
    possibleOutcomes: ['Cash prizes for grand finale', 'PPI / full-time Specialist Programmer interview opportunities'],
  }),
  makeProgramEntry({
    slug: 'flipkart-grid',
    name: 'Flipkart GRiD Campus Challenge',
    organization: 'Flipkart',
    hub: 'hackathons',
    categoryLabel: 'Flagship corporate engineering challenge',
    formatNote: 'Software, Information Security & Robotics tracks · PPI/PPO route',
    url: 'https://www.flipkartcareers.com/',
    overview:
      'Annual national engineering competition by Flipkart featuring Software Development, InfoSec, and Robotics tracks for engineering students across India.',
    aliases: ['Flipkart GRiD', 'Flipkart Grid'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['2nd Year+', 'Pre-Final Year', 'Final Year'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'Dual Degree'],
      summary: 'All accredited Indian engineering colleges eligible; teams usually include 1 to 3 students.',
    },
    possibleOutcomes: ['Summer internship & full-time SDE hiring interviews', 'Cash prizes per track'],
  }),
  makeProgramEntry({
    slug: 'walmart-codehers',
    name: 'Walmart CodeHers & Sparkplug',
    organization: 'Walmart Global Tech India',
    hub: 'hackathons',
    categoryLabel: 'Corporate hiring challenge',
    formatNote: 'Women-in-tech & campus coding tracks · Internship & SDE interviews',
    url: 'https://careers.walmart.com/',
    overview:
      'Annual engineering hiring competitions by Walmart Global Tech India offering MCQ and coding evaluations toward internship and full-time software engineering interviews.',
    aliases: ['Walmart CodeHers', 'Walmart Sparkplug'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year'],
      stageLabels: ['Pre-Final Year', 'Final Year'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'Dual Degree'],
      summary: 'CodeHers targets female engineering students in specified graduation batches.',
    },
    possibleOutcomes: ['Internship and full-time SDE interview invitations at Walmart Global Tech'],
  }),
  makeProgramEntry({
    slug: 'jpmorgan-code-for-good',
    name: 'JPMorganChase Code for Good',
    organization: 'JPMorganChase',
    hub: 'hackathons',
    categoryLabel: 'Social-impact hiring hackathon',
    formatNote: '24-hour NGO tech sprint · Pipeline to SEP / Internship',
    url: 'https://careers.jpmorgan.com/global/en/students/programs/code-for-good',
    overview:
      'Hackathon bringing university computer science and engineering students together to build software solutions for non-profits alongside firm technologists.',
    aliases: ['Code for Good', 'JPMorgan Code for Good'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year'],
      stageLabels: ['2nd Year (for next summer)', 'Pre-Final Year'],
      degrees: ['B.Tech / B.E.', 'MCA', 'M.Tech / M.E.'],
      summary: 'Primary evaluation route in India for Summer Software Engineer Intern and Software Engineer Program cohorts.',
    },
    possibleOutcomes: ['Evaluation for Software Engineer Internship / Full-Time SEP offers'],
  }),
  makeProgramEntry({
    slug: 'amazon-ml-challenge',
    name: 'Amazon ML Challenge & Summer School',
    organization: 'Amazon India',
    hub: 'hackathons',
    categoryLabel: 'Machine learning challenge & training',
    formatNote: 'ML hackathon + Amazon ML Summer School tracks',
    url: 'https://www.amazon.science/',
    overview:
      'Annual applied machine learning hackathon and science summer school by Amazon India giving engineering students hands-on ML modeling experience and scientist interaction.',
    aliases: ['Amazon ML Challenge', 'Amazon ML Summer School'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Master’s / PhD'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'M.Sc.', 'PhD'],
      summary: 'Requires Python and ML fundamentals; ML Summer School runs separate online screening.',
    },
    possibleOutcomes: ['Prizes & certificates', 'Potential Applied Scientist / ML intern screening alerts'],
  }),
  makeProgramEntry({
    slug: 'microsoft-imagine-cup',
    name: 'Microsoft Imagine Cup',
    organization: 'Microsoft',
    hub: 'hackathons',
    categoryLabel: 'Global student startup & AI competition',
    formatNote: 'Team product competition · Global finals & grants',
    url: 'https://imaginecup.microsoft.com/',
    overview:
      'Global student technology and AI entrepreneurship competition rewarding teams building scalable products using modern cloud and AI services.',
    aliases: ['Imagine Cup', 'Microsoft Imagine Cup'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['All University Stages'],
      degrees: ['Enrolled students aged 18+'],
      summary: 'Open across software, health, education, earth, and social innovation tracks.',
    },
    possibleOutcomes: ['Startup grants, Azure credits & global mentorship'],
  }),
  makeProgramEntry({
    slug: 'kaggle-competitions',
    name: 'Kaggle Applied ML Competitions',
    organization: 'Kaggle',
    hub: 'hackathons',
    categoryLabel: 'Data science & AI competitions',
    formatNote: 'Year-round global leaderboards · Prize & benchmark tracks',
    url: 'https://www.kaggle.com/competitions',
    overview:
      'Competitive data science and machine learning challenges hosted by research labs and industry teams with public notebooks and documented judging criteria.',
    aliases: ['Kaggle', 'Kaggle Competitions'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['All Student & Graduate Stages'],
      degrees: ['Open to all eligible participants per competition rules'],
      summary: 'Check regional payout rules per individual featured competition.',
    },
    possibleOutcomes: ['Competition medals & prize pools where eligible', 'Verifiable ML engineering portfolio'],
  }),

  // =========================================================================
  // 7. VIRTUAL JOB SIMULATIONS & TRAINING EXPERIENCES
  // =========================================================================
  {
    slug: 'forage-simulations',
    name: 'Forage Job Simulations',
    organization: 'Forage',
    hub: 'virtual-experience',
    categoryLabel: 'Self-paced job simulation, not employment',
    formatNote: 'Practice simulation only · Never employment or a real internship',
    url: 'https://www.theforage.com/simulations',
    overview:
      'Explore employer-designed virtual tasks across technology, finance, consulting, law and other fields. Simulations are not internships or job offers.',
    aliases: ['Forage Job Simulations', 'Forage'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'virtual_simulation_practice',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['Open-access across engineering, commerce, law, and management'],
      summary: 'Free, open-enrollment virtual task modules with no application or competitive screening.',
      note: 'EligibleIQ strictly prohibits labeling Forage modules as employment, work experience, or supervised internships.',
    },
    possibleOutcomes: ['Self-paced career exploration & completion certificate (practice only)'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'Forage Simulations Catalog',
        url: 'https://www.theforage.com/simulations',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  {
    slug: 'aicte-eduskills',
    name: 'AICTE EduSkills Virtual Internships',
    organization: 'AICTE / EduSkills',
    hub: 'virtual-experience',
    categoryLabel: 'Training cohort',
    formatNote: 'Partner-led virtual training · Verify host & credit norms',
    url: 'https://internship.aicte-india.org/internships/eduskills',
    overview:
      'Partner-led virtual learning and project cohorts; check actual host, eligibility, credentials and dates.',
    aliases: ['AICTE EduSkills Virtual Internships', 'EduSkills'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'training_coursework',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['B.Tech / B.E.', 'Diploma', 'BCA', 'MCA'],
      summary: 'Structured cohort training spanning AWS, Palo Alto, Juniper, Google Cloud, and Android tracks.',
    },
    possibleOutcomes: ['Cohort training certificate & vendor badge completion'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'AICTE EduSkills Portal',
        url: 'https://internship.aicte-india.org/internships/eduskills',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'infosys-springboard',
    name: 'Infosys Springboard Virtual Learning & Internships',
    organization: 'Infosys Springboard',
    hub: 'virtual-experience',
    categoryLabel: 'Guided virtual skilling & projects',
    formatNote: 'Free digital skilling · Virtual cohorts require course completion',
    url: 'https://infyspringboard.onwingspan.com/',
    overview:
      'Digital learning platform providing guided software, AI, and agile coursework alongside structured Infosys Springboard virtual project cohorts.',
    aliases: ['Infosys Springboard', 'Springboard Virtual Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'training_coursework',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year'],
      degrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'M.Sc.'],
      summary: 'Virtual project cohorts usually require completing prerequisite Springboard learning paths.',
    },
    possibleOutcomes: ['Mentored virtual team project & completion credentials (not direct Infosys job offer)'],
  }),
  makeProgramEntry({
    slug: 'futureskills-prime',
    name: 'NASSCOM FutureSkills Prime',
    organization: 'NASSCOM & MeitY',
    hub: 'virtual-experience',
    categoryLabel: 'National digital skilling initiative',
    formatNote: 'MeitY-NASSCOM incentive-backed tech certifications',
    url: 'https://www.futureskillsprime.in/',
    overview:
      'Joint MeitY and NASSCOM digital skilling ecosystem covering AI, Cybersecurity, Cloud, Big Data, and Full-Stack learning paths with NASSCOM badges.',
    aliases: ['FutureSkills Prime', 'NASSCOM FutureSkills'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'training_coursework',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['All Indian undergraduate, diploma, and graduate learners'],
      summary: 'Selected Government of India incentive programs subsidize certified assessment fees upon passing.',
    },
    possibleOutcomes: ['Industry-aligned NASSCOM skill credentials & fee reimbursement where active'],
  }),
  makeProgramEntry({
    slug: 'microsoft-applied-skills',
    name: 'Microsoft Learn Applied Skills',
    organization: 'Microsoft Learn',
    hub: 'virtual-experience',
    categoryLabel: 'Lab-assessed practical credentials',
    formatNote: 'Interactive lab assessments · Free verified skill proof',
    url: 'https://learn.microsoft.com/en-us/credentials/browse/?credential_types=applied%20skills',
    overview:
      'Scenario-based interactive lab credentials verifying practical execution across Azure, AI Document Intelligence, TypeScript, Power BI, and cloud security.',
    aliases: ['Microsoft Applied Skills'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'training_coursework',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['All Student & Graduate Stages'],
      degrees: ['Open-access practical lab assessments'],
      summary: 'Verify skills through real cloud sandboxes rather than multiple-choice tests.',
    },
    possibleOutcomes: ['Verifiable Microsoft Applied Skills digital credential'],
  }),

  // =========================================================================
  // 8. GRADUATE & DIPLOMA APPRENTICESHIPS
  // =========================================================================
  {
    slug: 'nats',
    name: 'National Apprenticeship Training Scheme',
    organization: 'NATS',
    hub: 'apprenticeships',
    categoryLabel: 'Graduate & diploma apprenticeship',
    formatNote: 'MoE / BoAT portal · Supervised workplace training',
    url: 'https://nats.education.gov.in/',
    overview:
      'Ministry of Education portal for degree and engineering diploma apprenticeships with PSU and industry hosts.',
    aliases: ['National Apprenticeship Training Scheme', 'NATS', 'NATS 2.0'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'graduate_apprenticeship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['fresh_graduate'],
      stageLabels: ['Fresh Graduate (within 3-5 yrs per MoE rules)'],
      degrees: ['B.Tech / B.E.', 'Diploma', 'BA / B.Sc. / B.Com / BCA (General Stream)'],
      summary: 'Supervised 1-year apprenticeship training with government-prescribed minimum stipend.',
    },
    possibleOutcomes: ['1-year supervised PSU or corporate apprenticeship', 'CoP proficiency certificate'],
    preparation: [
      'Check qualifications',
      'Register on official portal',
      'Review employer terms',
      'Prepare documents',
    ],
    stepDetails: [
      {
        label: 'Check qualifications',
        detail: 'Confirm eligible degree or diploma branch and graduation-year rules.',
      },
      {
        label: 'Register on official portal',
        detail: 'Create a NATS 2.0 student profile and verify college/board approval.',
      },
      {
        label: 'Review employer terms',
        detail: 'Inspect training location, duration, and monthly stipend split per host.',
      },
      {
        label: 'Prepare documents',
        detail: 'Keep provisional certificate, mark sheets, and Aadhaar-seeded bank ready.',
      },
    ],
    resources: [
      {
        label: 'NATS 2.0 Official Portal',
        url: 'https://nats.education.gov.in/',
        note: 'Ministry of Education / BoAT registration and verified establishment listings.',
      },
    ],
  },
  {
    slug: 'naps',
    name: 'National Apprenticeship Promotion Scheme',
    organization: 'NAPS',
    hub: 'apprenticeships',
    categoryLabel: 'Designated & optional trades',
    formatNote: 'MSDE portal · Employer apprenticeship contracts',
    url: 'https://www.apprenticeshipindia.gov.in/',
    overview:
      'MSDE apprenticeship portal spanning designated trades, optional trades, and employer contracts.',
    aliases: ['National Apprenticeship Promotion Scheme', 'NAPS'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'graduate_apprenticeship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['fresh_graduate'],
      stageLabels: ['ITI / Diploma / Graduate Trainees'],
      degrees: ['ITI', 'Diploma', 'B.Sc.', 'B.Com', 'B.Tech / B.E. (optional trades)'],
      summary: 'Administered by MSDE across manufacturing, IT support, and industrial trades.',
    },
    possibleOutcomes: ['Fixed-term apprenticeship contract with registered establishment'],
    preparation: [
      'Review trade requirements',
      'Explore employers',
      'Check training agreement',
      'Apply on portal',
    ],
    stepDetails: [
      {
        label: 'Review trade requirements',
        detail: 'Match your diploma, ITI, or vocational background to listed trades.',
      },
      {
        label: 'Explore employers',
        detail: 'Filter registered establishments by trade, district, and seat availability.',
      },
      {
        label: 'Check training agreement',
        detail: 'Read stipend structure, work hours, and contract duration carefully.',
      },
      {
        label: 'Apply on portal',
        detail: 'Complete eKYC and accept digital contracts only on Apprenticeship India.',
      },
    ],
    resources: [
      {
        label: 'Apprenticeship India (NAPS)',
        url: 'https://www.apprenticeshipindia.gov.in/',
        note: 'Official MSDE portal for candidate registration and apprenticeship contracts.',
      },
    ],
  },

  // =========================================================================
  // 9. SCHOLARSHIPS, GRANTS & STUDENT FUNDING
  // =========================================================================
  {
    slug: 'national-scholarship-portal',
    name: 'National Scholarship Portal',
    organization: 'Government of India',
    hub: 'scholarships',
    categoryLabel: 'Public scholarship directory',
    formatNote: 'Scheme-specific rules · Financial eligibility never inferred',
    url: 'https://scholarships.gov.in/',
    overview:
      'Centralized public directory of national and state scholarship schemes, each with its own rules and windows.',
    aliases: ['National Scholarship Portal', 'NSP'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'scholarship_grant',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Undergraduate', 'Postgraduate', 'Diploma'],
      degrees: ['Recognized central & state higher-education courses'],
      summary: 'OTR registration and institute nodal officer verification required; income/category limits vary per scheme.',
      note: 'EligibleIQ never assumes family income, domicile, or category eligibility.',
    },
    possibleOutcomes: ['Annual tuition or maintenance grant disbursed via DBT'],
    preparation: [
      'Identify relevant scheme',
      'Check income and academic rules',
      'Prepare documents',
      'Review submission instructions',
    ],
    stepDetails: [
      {
        label: 'Identify relevant scheme',
        detail: 'Compare central ministry, UGC, AICTE, and state scholarship scopes.',
      },
      {
        label: 'Check income and academic rules',
        detail: 'Verify current income limits, marks cutoffs, and domicile clauses directly.',
      },
      {
        label: 'Prepare documents',
        detail: 'Organize bonafide certificate, transcripts, and valid authority proofs.',
      },
      {
        label: 'Review submission instructions',
        detail: 'Complete OTR registration and track institute nodal officer verification.',
      },
    ],
    resources: [
      {
        label: 'National Scholarship Portal',
        url: 'https://scholarships.gov.in/',
        note: 'Official central & state scheme directory, OTR guide, and nodal verification rules.',
      },
    ],
  },
  makeProgramEntry({
    slug: 'aicte-pragati-saksham-swanath',
    name: 'AICTE Pragati, Saksham & Swanath Scholarships',
    organization: 'AICTE',
    hub: 'scholarships',
    categoryLabel: 'Technical education scholarships',
    formatNote: 'AICTE Degree & Diploma schemes · Applied via NSP',
    url: 'https://www.aicte-india.org/schemes/students-development-schemes',
    overview:
      'Dedicated AICTE scholarship schemes supporting girl students (Pragati), specially-abled students (Saksham), and orphaned/affected students (Swanath) in technical degree and diploma courses.',
    aliases: ['AICTE Pragati', 'AICTE Saksham', 'AICTE Swanath'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'scholarship_grant',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year'],
      stageLabels: ['1st Year Admitted Students (or Lateral Entry 2nd Year)'],
      degrees: ['AICTE-approved B.Tech / B.E.', 'AICTE-approved Diploma'],
      summary: 'Family income ceiling, scheme quota, and state/central merit rules apply strictly per scheme guideline.',
    },
    possibleOutcomes: ['Annual educational grant disbursed via DBT through NSP'],
  }),
  makeProgramEntry({
    slug: 'reliance-foundation-scholarships',
    name: 'Reliance Foundation Scholarships',
    organization: 'Reliance Foundation',
    hub: 'scholarships',
    categoryLabel: 'Merit-cum-means & PG tech scholarship',
    formatNote: 'Undergraduate (all streams) & Postgraduate (AI, CS, Engineering)',
    url: 'https://www.scholarships.reliancefoundation.org/',
    overview:
      'National scholarship cohorts supporting first-year undergraduates (merit-cum-means) and first-year postgraduate students in AI, computer sciences, and engineering.',
    aliases: ['Reliance Foundation Scholarship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'scholarship_grant',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'postgraduate'],
      stageLabels: ['1st Year Undergraduate', '1st Year Postgraduate'],
      degrees: ['Any Full-Time UG Stream', 'M.Tech / M.Sc. (AI, CS, Maths, ECE, Energy)'],
      summary: 'Includes aptitude screening; UG track applies family income rules while PG track evaluates academic & leadership merit.',
    },
    possibleOutcomes: ['Multi-year educational grant & alumni mentorship network'],
  }),
  makeProgramEntry({
    slug: 'dst-inspire-she',
    name: 'DST INSPIRE Scholarship for Higher Education',
    organization: 'Department of Science and Technology',
    hub: 'scholarships',
    categoryLabel: 'Basic & natural sciences scholarship',
    formatNote: 'DST SHE · Top 1% Class 12 & national exam rankers',
    url: 'https://online-inspire.gov.in/',
    overview:
      'Government of India merit scholarship encouraging students in basic and natural sciences (B.Sc., BS, Integrated M.Sc.) alongside summer research mentorship.',
    aliases: ['DST INSPIRE SHE', 'INSPIRE Scholarship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'scholarship_grant',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year'],
      stageLabels: ['1st Year B.Sc. / BS / Integrated M.Sc.'],
      degrees: ['B.Sc.', 'BS', 'Integrated M.Sc. (Physics, Chemistry, Maths, Biology, Stats, Earth Sciences)'],
      summary: 'Requires top 1% Class 12 board performance or qualifying national rank in JEE/NEET/IISER IAT.',
    },
    possibleOutcomes: ['Annual scholarship grant & summer research mentorship allowance'],
  }),
  makeProgramEntry({
    slug: 'anrf-research-grants',
    name: 'ANRF Student & Early-Career Research Schemes',
    organization: 'Anusandhan National Research Foundation',
    hub: 'research-fellowships',
    categoryLabel: 'National research funding body',
    formatNote: 'ANRF (formerly SERB) · Doctoral & early-career programs',
    url: 'https://www.anrf.gov.in/',
    overview:
      'National science and engineering funding portal governing Prime Minister’s Fellowship for Doctoral Research, NPDF, and academic research awards.',
    aliases: ['ANRF', 'SERB Fellowships', 'PM Fellowship for Doctoral Research'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'research_fellowship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['postgraduate'],
      stageLabels: ['Doctoral Scholars & PhD Graduates'],
      degrees: ['PhD / Post-Doctoral Research'],
      summary: 'Supports industry-linked PhD fellowships and national post-doctoral fellowships across STEM disciplines.',
    },
    possibleOutcomes: ['Funded doctoral or post-doctoral research grant'],
  }),

  // =========================================================================
  // 10. FRESHERS PORTALS & CAREER SERVICES
  // =========================================================================
  {
    slug: 'ncs-career-schemes',
    name: 'National Career Service Career Schemes',
    organization: 'Ministry of Labour and Employment',
    hub: 'freshers',
    categoryLabel: 'Public career discovery directory',
    formatNote: 'Official GoI job & career services portal',
    url: 'https://ncs.gov.in/careerSchemes',
    overview:
      'Official career schemes and links to employment, apprenticeship and scholarship resources.',
    aliases: ['National Career Service Career Schemes', 'NCS'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'direct_employer_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate'],
      stageLabels: ['Final Year', 'Fresh Graduate'],
      degrees: ['All academic and vocational streams'],
      summary: 'Public registration portal for job fairs, placement drives, and government career schemes.',
    },
    possibleOutcomes: ['Verified public employer listings & career counseling access'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'National Career Service Portal',
        url: 'https://ncs.gov.in/careerSchemes',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },
  {
    slug: 'aicte-career',
    name: 'AICTE Career Portal',
    organization: 'AICTE',
    hub: 'freshers',
    categoryLabel: 'Account-based career portal',
    formatNote: 'AICTE Student Career Portal · Account access required',
    url: 'https://student-career-portal.aicte-india.org/',
    overview:
      'Career preparation, contests and opportunities. Account access may be required; no automatic extraction of private listings.',
    aliases: ['AICTE Career Portal'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'direct_employer_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'Diploma', 'MCA', 'MBA'],
      summary: 'Designed for students enrolled in AICTE-approved technical institutions.',
    },
    possibleOutcomes: ['Employer campus contests, workshops & fresher placement alerts'],
    preparation: [
      'Read current official notice',
      'Check eligibility and dates',
      'Prepare required documents',
    ],
    stepDetails: [
      {
        label: 'Read current official notice',
        detail: 'Confirm the actual cycle and application channel directly with the organizer.',
      },
      {
        label: 'Check eligibility and dates',
        detail: 'Check degree, graduation year, location, experience and any qualification conditions in the notice.',
      },
      {
        label: 'Prepare required documents',
        detail: 'Use only the organizer’s stated application instructions.',
      },
    ],
    resources: [
      {
        label: 'AICTE Student Career Portal',
        url: 'https://student-career-portal.aicte-india.org/',
        note: 'Official discovery or preparation page; not evidence of a currently open application.',
      },
    ],
  },

  // =========================================================================
  // 11. INTERNATIONAL RESEARCH & STUDENT PROGRAMS (INDIAN APPLICANTS ELIGIBLE)
  // =========================================================================
  makeProgramEntry({
    slug: 'mitacs-globalink',
    name: 'Mitacs Globalink Research Internship',
    organization: 'Mitacs Canada',
    hub: 'research-fellowships',
    categoryLabel: 'International funded summer research',
    formatNote: '12-week Canadian university research · Check annual country status',
    url: 'https://www.mitacs.ca/our-programs/globalink-research-internship-students/',
    overview:
      'Competitive 12-week international research internship matching senior undergraduates from participating countries with faculty mentors at Canadian universities.',
    aliases: ['Mitacs Globalink', 'Mitacs GRI'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'international_program',
    geography: 'International',
    eligibilityInfo: {
      stages: ['pre_final_year'],
      stageLabels: ['Pre-Final Year (1-3 semesters remaining at start)'],
      degrees: ['B.Tech / B.E.', 'Integrated Master’s', 'B.Sc. (Honours)'],
      summary: 'Historically open to Indian partner and non-partner universities with strong CGPA cutoffs; verify India partner inclusion each cycle.',
    },
    possibleOutcomes: ['12-week supervised research in Canada', 'Travel, housing & living stipend where funded'],
    historicalGuidance: {
      timingLabel: 'Typically Aug-Sep applications for next May-Oct cohort',
      note: 'Confirm participating partner countries and eligible home-institution list directly on Mitacs.',
    },
  }),
  makeProgramEntry({
    slug: 'daad-wise',
    name: 'DAAD WISE Working Internships in Science & Engineering',
    organization: 'DAAD Germany',
    hub: 'research-fellowships',
    categoryLabel: 'International STEM research scholarship',
    formatNote: 'German universities & research institutes · Indian students',
    url: 'https://www.daad.in/en/find-funding/daad-scholarships-for-india/',
    overview:
      'Scholarship program by DAAD supporting Indian engineering, mathematics, and natural science undergraduates to undertake 2-3 month summer research internships in Germany.',
    aliases: ['DAAD WISE', 'DAAD Working Internships'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'international_program',
    geography: 'International',
    eligibilityInfo: {
      stages: ['pre_final_year'],
      stageLabels: ['Pre-Final Year (5th/6th semester at application)'],
      degrees: ['B.Tech / B.E.', 'Integrated M.Tech / M.Sc.'],
      summary: 'Requires an invitation letter from a German professor and enrollment in selected Indian institutes with high academic marks.',
    },
    possibleOutcomes: ['Funded summer research stay in Germany', 'Monthly scholarship, travel subsidy & insurance'],
    historicalGuidance: {
      timingLabel: 'Typically Oct-Nov deadline for next Summer internship',
      note: 'Start contacting German lab supervisors 3-4 months ahead of the DAAD deadline.',
    },
  }),
  makeProgramEntry({
    slug: 'cern-summer-student',
    name: 'CERN Summer Student Programme',
    organization: 'CERN',
    hub: 'research-fellowships',
    categoryLabel: 'International particle physics & CS program',
    formatNote: 'Geneva on-site cohort (8-13 weeks) · Open to Indian nationals',
    url: 'https://careers.cern/summer',
    overview:
      'On-site summer research and lecture series at CERN in Geneva for physics, engineering, and computing students from Member and Associate Member States including India.',
    aliases: ['CERN Summer Student', 'CERN Openlab'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'international_program',
    geography: 'International',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year (3+ yrs completed)', 'Final Year', 'M.Sc. / M.Tech'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'B.Sc.', 'M.Sc. (Physics, CS, Engineering)'],
      summary: 'India is an Associate Member State; Indian applicants apply under the Member/Associate Member track (verify CERN notice each cycle).',
    },
    possibleOutcomes: ['8-13 week paid research stay at CERN Geneva + CERN Openlab tracks'],
    historicalGuidance: {
      timingLabel: 'Typically Nov-Jan applications for Summer stay',
      note: 'Also monitor CERN Openlab Summer Student Programme for computing specialists.',
    },
  }),
  makeProgramEntry({
    slug: 'charpak-lab-scholarship',
    name: 'Charpak Lab Scholarship (Research Internship in France)',
    organization: 'French Embassy in India / Campus France',
    hub: 'research-fellowships',
    categoryLabel: 'Indo-French research internship grant',
    formatNote: '1-3 month lab stay in France · Open to Indian students',
    url: 'https://www.inde.campusfrance.org/charpak-scholarships',
    overview:
      'Scholarship awarded by the French Embassy in India enabling Indian Bachelor’s and Master’s students to complete summer research internships in French laboratories.',
    aliases: ['Charpak Lab Scholarship', 'Charpak Scholarship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'international_program',
    geography: 'International',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.', 'BA / MA'],
      summary: 'Requires an official invitation or acceptance letter from a French laboratory prior to scholarship submission.',
    },
    possibleOutcomes: ['Monthly living allowance, visa fee waiver & student insurance in France'],
  }),
  makeProgramEntry({
    slug: 'oist-research-internship',
    name: 'OIST Research Internship Program',
    organization: 'Okinawa Institute of Science and Technology',
    hub: 'research-fellowships',
    categoryLabel: 'International funded lab rotation',
    formatNote: 'Japan · Biannual intakes for UG & Master’s students',
    url: 'https://admissions.oist.jp/oist-research-internship-program-description',
    overview:
      'Fully funded 2-to-6 month educational research internships at OIST in Japan across neuroscience, physics, chemistry, biology, AI, and mathematics.',
    aliases: ['OIST Internship', 'OIST Research Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'international_program',
    geography: 'International',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Fresh Graduate', 'Master’s'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Open globally including Indian applicants; evaluated on SOP, transcripts, and professor match.',
    },
    possibleOutcomes: ['Allowance, round-trip airfare, housing & lab research training in Okinawa'],
    historicalGuidance: {
      timingLabel: 'Biannual calls (Spring/Summer and Autumn/Winter)',
      note: 'Requires two recommendation letters and a statement of research interest.',
    },
  }),
  makeProgramEntry({
    slug: 'epfl-summer-research',
    name: 'Summer@EPFL & Life Sciences Research Programs',
    organization: 'EPFL Switzerland',
    hub: 'research-fellowships',
    categoryLabel: 'International summer research fellowship',
    formatNote: 'Lausanne, Switzerland · CS, Data Science & Life Sciences',
    url: 'https://www.epfl.ch/schools/ic/education/summer-epfl/',
    overview:
      'Competitive 2-to-3 month paid summer research fellowships in computer science, engineering, and life sciences hosted by EPFL laboratories in Switzerland.',
    aliases: ['Summer@EPFL', 'EPFL SRP'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'international_program',
    geography: 'International',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'postgraduate'],
      stageLabels: ['2nd Year+', 'Pre-Final Year', '1st Year Master’s'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Open internationally across IC (Computer & Communication Sciences) and School of Life Sciences.',
    },
    possibleOutcomes: ['Monthly living stipend, travel allowance & EPFL lab mentorship'],
  }),
  makeProgramEntry({
    slug: 'eth-zurich-ssr',
    name: 'ETH Zurich Student Summer Research Fellowship',
    organization: 'ETH Zurich (Dept. of Computer Science)',
    hub: 'research-fellowships',
    categoryLabel: 'International CS research fellowship',
    formatNote: 'Zurich, Switzerland · July-August cohort',
    url: 'https://inf.ethz.ch/studies/summer-research-fellowship.html',
    overview:
      'Two-month summer fellowship in computer science allowing international undergraduate and master’s students to obtain research experience in ETH Zurich labs.',
    aliases: ['ETH Zurich SSR', 'ETH Summer Research Fellowship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'international_program',
    geography: 'International',
    eligibilityInfo: {
      stages: ['pre_final_year', 'final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', '1st Year Master’s'],
      degrees: ['B.Tech / B.E.', 'B.Sc. CS', 'M.Sc. CS', 'M.Tech CS'],
      summary: 'Applicants must still be enrolled in their degree programme at the start of the summer stay.',
    },
    possibleOutcomes: ['Monthly Swiss stipend, travel & visa support, ETH research project'],
  }),
  makeProgramEntry({
    slug: 'iusstf-khorana-bose',
    name: 'IUSSTF Khorana & S.N. Bose Scholars Program',
    organization: 'Indo-U.S. Science and Technology Forum',
    hub: 'research-fellowships',
    categoryLabel: 'Bilateral Indo-US research program',
    formatNote: 'Verify current cycle status · Historically seasonal/dormant',
    url: 'https://iusstf.org/',
    overview:
      'Bilateral Indo-U.S. summer research exchange programs managed with IUSSTF and SERB/DBT. Availability depends strictly on active bilateral funding renewals.',
    aliases: ['Khorana Program', 'S.N. Bose Scholars Program', 'IUSSTF'],
    programCondition: 'dormant',
    outcomeClassification: 'international_program',
    geography: 'International',
    eligibilityInfo: {
      stages: ['pre_final_year', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Integrated Master’s'],
      degrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.'],
      summary: 'Historically targeted Indian STEM and biotech pre-final year students; confirm active renewal on IUSSTF before preparing.',
    },
    possibleOutcomes: ['Verify active status on IUSSTF portal before planning applications'],
  }),

  // =========================================================================
  // 12. ADDITIONAL HIGH-VALUE NATIONAL & RESEARCH PORTALS
  // =========================================================================
  makeProgramEntry({
    slug: 'c-dac-projects',
    name: 'C-DAC Academic & High-Performance Computing Training',
    organization: 'Centre for Development of Advanced Computing',
    hub: 'government-tech',
    categoryLabel: 'Supercomputing & public digital tech',
    formatNote: 'C-DAC Pune, Bengaluru, Noida & Centres',
    url: 'https://www.cdac.in/',
    overview:
      'Student project internships, PG diploma tracks (CCAT), and high-performance computing initiatives across C-DAC centres nationwide.',
    aliases: ['C-DAC Training', 'C-DAC Internship'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Final Year', 'Fresh Graduate', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'BCA', 'MCA', 'M.Sc. CS/IT', 'M.Tech / M.E.'],
      summary: 'Covers HPC, embedded systems, cybersecurity, and AI national mission projects.',
    },
    possibleOutcomes: ['Applied public-sector R&D exposure and technical training tracks'],
  }),
  makeProgramEntry({
    slug: 'sebi-it-internship',
    name: 'SEBI IT & Legal/Research Internships',
    organization: 'Securities and Exchange Board of India',
    hub: 'government-tech',
    categoryLabel: 'Financial regulator tech & research',
    formatNote: 'SEBI Mumbai · Engineering, Finance & Law tracks',
    url: 'https://www.sebi.gov.in/',
    overview:
      'Periodic internship notices by SEBI welcoming postgraduate and final-year engineering, data science, finance, and law students across regulatory tech verticals.',
    aliases: ['SEBI Internship'],
    programCondition: 'unannounced',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'postgraduate'],
      stageLabels: ['Final Year', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'MCA', 'M.Sc.', 'MBA', 'LLB'],
      summary: 'Requires specific institutional endorsement and meets eligibility stated per SEBI public notice.',
    },
    possibleOutcomes: ['Regulatory technology and market infrastructure internship experience'],
  }),
  makeProgramEntry({
    slug: 'nabard-internship',
    name: 'NABARD Student Internship Scheme',
    organization: 'National Bank for Agriculture and Rural Development',
    hub: 'internships',
    categoryLabel: 'Development banking & agri-tech internship',
    formatNote: 'NABARD Regional Offices & Head Office',
    url: 'https://www.nabard.org/',
    overview:
      'Summer internship scheme supporting postgraduate students in agriculture, rural management, economics, data science, and engineering across regional offices.',
    aliases: ['NABARD Internship', 'NABARD SIS'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'government_internship',
    geography: 'India',
    eligibilityInfo: {
      stages: ['final_year', 'postgraduate'],
      stageLabels: ['Final Year (5-yr integrated)', 'Postgraduate'],
      degrees: ['M.Sc.', 'MBA / PGDM', 'MA Economics', 'B.Tech / M.Tech (Agri/Data)'],
      summary: 'Typically accepts applications in spring for summer field and analytical assignments.',
    },
    possibleOutcomes: ['Paid development research & regional office project assignment'],
  }),
  makeProgramEntry({
    slug: 'mygov-yuva-campus',
    name: 'MyGov Campus Ambassador & YUVA Innovation',
    organization: 'MyGov India',
    hub: 'developer-programs',
    categoryLabel: 'Civic & digital youth engagement',
    formatNote: 'Government of India civic tech & youth ideation platform',
    url: 'https://www.mygov.in/',
    overview:
      'National citizen-engagement platform hosting campus ambassador drives, national innovation challenges, and policy essay/design sprints.',
    aliases: ['MyGov India', 'MyGov Campus'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'student_developer_program',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['All Student & Youth Stages'],
      degrees: ['Open across all university disciplines'],
      summary: 'Participate in verified ministry design competitions, policy ideation, and hackathons.',
    },
    possibleOutcomes: ['Certificates, national recognition & ministry competition prizes'],
  }),
  makeProgramEntry({
    slug: 'devfolio-hackathons',
    name: 'Devfolio University & Web3/AI Hackathons',
    organization: 'Devfolio',
    hub: 'hackathons',
    categoryLabel: 'Hackathon discovery platform',
    formatNote: 'Student & organizer hackathons · Verify organizer terms',
    url: 'https://devfolio.co/hackathons',
    overview:
      'Directory of campus, corporate, and open-source hackathons across India and globally; check each hackathon’s own official rules and sponsor terms.',
    aliases: ['Devfolio', 'ETHIndia'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'competition_hiring',
    geography: 'India',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate'],
      stageLabels: ['Early Year (1st-2nd)', 'Pre-Final Year', 'Final Year', 'Fresh Graduate'],
      degrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'B.Des'],
      summary: 'Check individual hackathon track eligibility and team rules before registering.',
    },
    possibleOutcomes: ['Bounties, sponsor grants, hiring fast-tracks & hackathon prizes'],
  }),
  makeProgramEntry({
    slug: 'google-summer-step-careers',
    name: 'Google Student Careers & STEP Internships',
    organization: 'Google',
    hub: 'internships',
    categoryLabel: 'Corporate student internships',
    formatNote: 'Google Careers Student Hub · Cohort-specific applications',
    url: 'https://www.google.com/about/careers/applications/students/',
    overview:
      'Official student career hub covering STEP (1st/2nd year), Software Engineering Winter/Summer Internships, Research Internships, and University Graduate roles.',
    aliases: ['Google STEP', 'Google Student Internships'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'direct_employer_hiring',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Early Year (STEP)', 'Pre-Final Year (SWE Intern)', 'Final Year / PhD'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'M.Sc.', 'PhD'],
      summary: 'Batch and country eligibility are strictly defined on each published job requisition.',
    },
    possibleOutcomes: ['Paid corporate engineering or research internship / university grad role'],
  }),
  makeProgramEntry({
    slug: 'microsoft-student-careers',
    name: 'Microsoft University Careers & Explore Track',
    organization: 'Microsoft',
    hub: 'internships',
    categoryLabel: 'Corporate university internships',
    formatNote: 'Official Microsoft University Recruiting portal',
    url: 'https://careers.microsoft.com/v2/global/en/students',
    overview:
      'Official hub for Microsoft Software Engineering Internships, Research Internships, Data Science cohorts, and University Graduate openings.',
    aliases: ['Microsoft Student Careers', 'Microsoft SWE Intern'],
    programCondition: 'seasonal_reference',
    outcomeClassification: 'direct_employer_hiring',
    geography: 'Global / Remote',
    eligibilityInfo: {
      stages: ['early_year', 'pre_final_year', 'final_year', 'fresh_graduate', 'postgraduate'],
      stageLabels: ['Pre-Final Year', 'Final Year', 'Fresh Graduate', 'Postgraduate'],
      degrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'M.Sc.', 'MCA'],
      summary: 'Monitor location-specific requisitions (Hyderabad, Bengaluru, Noida) directly on Microsoft Careers.',
    },
    possibleOutcomes: ['Corporate internship & PPO return offer consideration'],
  }),
];

export type ProgramAudienceFilterId =
  | 'all'
  | 'research'
  | 'qualification_pathways'
  | 'early_year'
  | 'final_year'
  | 'fresh_graduate'
  | 'international';

export const PROGRAM_AUDIENCE_FILTERS: ReadonlyArray<{
  id: ProgramAudienceFilterId;
  label: string;
}> = [
  { id: 'all', label: 'All pathways' },
  { id: 'research', label: 'Research' },
  { id: 'qualification_pathways', label: 'Qualification pathways' },
  { id: 'early_year', label: 'Early-year students' },
  { id: 'final_year', label: 'Final-year students' },
  { id: 'fresh_graduate', label: 'Fresh graduates' },
  { id: 'international', label: 'International' },
];

export function matchesProgramAudienceFilter(
  program: RecurringProgram,
  filterId: ProgramAudienceFilterId
): boolean {
  if (filterId === 'all') return true;
  const outcome = getProgramOutcomeClassification(program);
  const stages = program.eligibilityInfo?.stages || [];

  switch (filterId) {
    case 'research':
      return (
        program.hub === 'research-fellowships' ||
        outcome === 'research_internship' ||
        outcome === 'research_fellowship' ||
        outcome === 'international_program'
      );
    case 'qualification_pathways':
      return (
        Boolean(program.qualificationRelationship) ||
        outcome === 'qualification_portal' ||
        program.hub === 'exam-to-career'
      );
    case 'early_year':
      return stages.includes('early_year') || stages.includes('pre_final_year');
    case 'final_year':
      return stages.includes('final_year');
    case 'fresh_graduate':
      return stages.includes('fresh_graduate');
    case 'international':
      return program.geography === 'International' || outcome === 'international_program';
    default:
      return true;
  }
}

export function getProgram(slug: string) {
  return PROGRAMS.find((p) => p.slug === slug);
}

export function getEditorialProviders(): readonly EditorialProviderGroup[] {
  const byOrg = new Map<string, RecurringProgram[]>();
  for (const program of PROGRAMS) {
    const existing = byOrg.get(program.organization) ?? [];
    existing.push(program);
    byOrg.set(program.organization, existing);
  }

  return Array.from(byOrg.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, programs]) => {
      const hubs = Array.from(new Set(programs.map((p) => p.hub)));
      const focus = hubs.map((h) => CAREER_HUBS[h].title).join(' · ');
      return {
        name,
        focus,
        primaryUrl: programs[0].url,
        hubs,
        programs,
      };
    });
}

export interface ProgramProfileRecommendation {
  program: RecurringProgram;
  matchScore: number;
  reasons: string[];
}

function mapStudentAcademicStageToTag(stage: string): StudentStageTag | null {
  const s = (stage || '').toLowerCase();
  if (s.includes('early') || s.includes('1st') || s.includes('2nd')) return 'early_year';
  if (s.includes('pre-final') || s.includes('3rd')) return 'pre_final_year';
  if (s.includes('final')) return 'final_year';
  if (s.includes('graduate') || s.includes('fresher')) return 'fresh_graduate';
  if (s.includes('post') || s.includes('master') || s.includes('phd')) return 'postgraduate';
  return null;
}

/**
 * Matches recurring & hidden student programs to a StudentProfile without
 * asserting guaranteed eligibility or fabricating active deadlines.
 */
export function selectRelevantProgramsForProfile(
  programs: readonly RecurringProgram[],
  profile: Partial<StudentProfile>
): ProgramProfileRecommendation[] {
  const stageTag = mapStudentAcademicStageToTag(profile.academicStage || '');
  const degreeNorm = (profile.degree || '').trim().toLowerCase();
  const exams = (profile.qualifiedExams || []).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const interests = (profile.interests || []).map((i) => i.trim().toLowerCase()).filter(Boolean);
  const skills = (profile.skills || []).map((s) => s.trim().toLowerCase()).filter(Boolean);

  const scored: ProgramProfileRecommendation[] = [];

  for (const program of programs) {
    const cond = getProgramCondition(program);
    if (cond === 'discontinued') continue;

    let matchScore = 0;
    const reasons: string[] = [];

    // 1. Qualification / exam alignment (strongest explicit pathway link)
    const qKey = program.qualificationRelationship?.examKey?.toLowerCase();
    if (qKey && exams.some((e) => e.includes(qKey) || qKey.includes(e))) {
      matchScore += 35;
      reasons.push(`Linked to your reported ${program.qualificationRelationship!.examKey} qualification.`);
    }

    // 2. Academic stage alignment
    const programStages = program.eligibilityInfo?.stages || [];
    if (stageTag && programStages.includes(stageTag)) {
      matchScore += 20;
      reasons.push(`Open to ${STUDENT_STAGE_LABELS[stageTag]} learners.`);
    }

    // 3. Degree alignment
    if (degreeNorm && program.eligibilityInfo?.degrees.length) {
      const degToken = degreeNorm.split('/')[0].trim();
      const degreeHit = program.eligibilityInfo.degrees.some((d) => {
        const dl = d.toLowerCase();
        return dl.includes(degToken) || dl.includes('any') || dl.includes('open');
      });
      if (degreeHit) {
        matchScore += 15;
        reasons.push(`Accepts ${profile.degree} background per typical guidelines.`);
      }
    }

    // 4. Category / interest alignment
    const hubCategory = CAREER_HUBS[program.hub]?.category.toLowerCase() || '';
    const haystack = `${program.name} ${program.overview} ${program.categoryLabel} ${hubCategory}`.toLowerCase();
    if (interests.some((int) => haystack.includes(int) || hubCategory.includes(int))) {
      matchScore += 18;
      reasons.push(`Matches your saved interest in ${CAREER_HUBS[program.hub].title}.`);
    }

    // 5. Skill alignment
    const matchedSkills = skills.filter((sk) => sk.length >= 2 && haystack.includes(sk));
    if (matchedSkills.length > 0) {
      matchScore += Math.min(14, matchedSkills.length * 7);
      reasons.push(`Relevant to ${matchedSkills.slice(0, 2).join(', ')}.`);
    }

    if (matchScore > 0) {
      // Slight preference for active/seasonal programs over dormant ones
      if (cond === 'dormant' || cond === 'suspended') {
        matchScore -= 10;
      }
      scored.push({
        program,
        matchScore,
        reasons: reasons.slice(0, 2),
      });
    }
  }

  return scored.sort(
    (a, b) => b.matchScore - a.matchScore || a.program.name.localeCompare(b.program.name)
  );
}

// Conservative association: explicit title prefix and exact official hostname.
// Never infer a current cycle from a directory page, summary mention or historical dates.
export function selectProgramCycles(
  program: RecurringProgram,
  records: OpportunityRecord[],
  now = new Date()
) {
  const host = new URL(program.url).hostname.replace(/^www\./, '');
  return selectCareerHubOpenings(records, program.hub, now).filter((r) => {
    try {
      const source = new URL(r.officialUrl);
      const sourceHost = source.hostname.replace(/^www\./, '');
      if (
        source.protocol !== 'https:' ||
        (sourceHost !== host && !(program.slug === 'jncasr-srfp' && sourceHost === 'jncasr.ac.in')) ||
        r.verificationStatus !== 'officially_verified'
      )
        return false;
      const title = r.title.toLowerCase().trim();
      return program.aliases.some(
        (a) =>
          title === a.toLowerCase() ||
          title.startsWith(a.toLowerCase() + ' ') ||
          title.startsWith(a.toLowerCase() + ':')
      );
    } catch {
      return false;
    }
  });
}
