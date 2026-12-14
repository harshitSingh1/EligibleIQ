import type { OpportunityRecord } from '@/lib/opportunities-data';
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
}

export interface EditorialProviderGroup {
  name: string;
  focus: string;
  primaryUrl: string;
  hubs: readonly CareerHubId[];
  programs: readonly RecurringProgram[];
}

export const PROGRAMS: readonly RecurringProgram[] = [
  {
    slug: 'gsoc',
    name: 'Google Summer of Code',
    organization: 'Google',
    hub: 'open-source',
    categoryLabel: 'Open-source mentorship',
    formatNote: 'Mentored open-source track · Not Google employment',
    url: 'https://summerofcode.withgoogle.com/',
    overview: 'Mentored open-source contributions with participating host organizations. Not Google employment.',
    aliases: ['Google Summer of Code', 'GSoC'],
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
  },
  {
    slug: 'outreachy',
    name: 'Outreachy',
    organization: 'Outreachy',
    hub: 'open-source',
    categoryLabel: 'Open-source internship',
    formatNote: 'Paid remote mentorship · Cycle-specific eligibility',
    url: 'https://www.outreachy.org/',
    overview: 'Paid, remote open-source and open-science internships with cycle-specific eligibility rules.',
    aliases: ['Outreachy'],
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
    overview: 'Structured mentorship cohorts across Linux Foundation, CNCF, and open infrastructure projects.',
    aliases: ['LFX Mentorship'],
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
    slug: 'tcs-ion-nqt',
    name: 'TCS iON NQT',
    organization: 'TCS iON',
    hub: 'exam-to-career',
    categoryLabel: 'Score-based assessment',
    formatNote: 'Portable scorecard · Separate from direct TCS hiring',
    url: 'https://www.tcsion.com/hub/national-qualifier-test/',
    overview: 'Standardized assessment scorecard used by participating employers; employer shortlisting is separate.',
    aliases: ['TCS iON NQT'],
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
    slug: 'cloud-arcade',
    name: 'Google Cloud Arcade',
    organization: 'Google Cloud',
    hub: 'developer-programs',
    categoryLabel: 'Cloud skill sprint',
    formatNote: 'Hands-on lab learning · Edition-specific rules',
    url: 'https://www.cloudskillsboost.google/',
    overview: 'Hands-on cloud learning sprints and skill badge challenges with edition-specific rules.',
    aliases: ['Google Cloud Arcade', 'Cloud Arcade'],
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
  {
    slug: 'sih',
    name: 'Smart India Hackathon',
    organization: 'Smart India Hackathon',
    hub: 'hackathons',
    categoryLabel: 'National hackathon',
    formatNote: 'Institutional team nomination · Edition-specific themes',
    url: 'https://www.sih.gov.in/',
    overview: 'Nationwide innovation hackathon with ministry problem statements and institutional team rules.',
    aliases: ['Smart India Hackathon'],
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
  {
    slug: 'nats',
    name: 'National Apprenticeship Training Scheme',
    organization: 'NATS',
    hub: 'apprenticeships',
    categoryLabel: 'Graduate & diploma apprenticeship',
    formatNote: 'MoE / BoAT portal · Supervised workplace training',
    url: 'https://nats.education.gov.in/',
    overview: 'Ministry of Education portal for degree and engineering diploma apprenticeships with PSU and industry hosts.',
    aliases: ['National Apprenticeship Training Scheme', 'NATS'],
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
    overview: 'MSDE apprenticeship portal spanning designated trades, optional trades, and employer contracts.',
    aliases: ['National Apprenticeship Promotion Scheme', 'NAPS'],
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
  {
    slug: 'national-scholarship-portal',
    name: 'National Scholarship Portal',
    organization: 'Government of India',
    hub: 'scholarships',
    categoryLabel: 'Public scholarship directory',
    formatNote: 'Scheme-specific rules · Financial eligibility never inferred',
    url: 'https://scholarships.gov.in/',
    overview: 'Centralized public directory of national and state scholarship schemes, each with its own rules and windows.',
    aliases: ['National Scholarship Portal'],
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
  {
    slug: 'aicte-internships',
    name: 'AICTE Internship Portal',
    organization: 'AICTE',
    hub: 'internships',
    categoryLabel: 'Academic internship portal',
    formatNote: 'Discovery platform · Host organizations set terms',
    url: 'https://internship.aicte-india.org/internships',
    overview: 'National student internship discovery portal where verified host organizations publish their own terms.',
    aliases: ['AICTE Internship Portal'],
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
  ...[
  {
    "slug": "nptel-internships",
    "name": "NPTEL Summer/Winter Internships",
    "organization": "NPTEL",
    "hub": "research-fellowships",
    "categoryLabel": "Research internship pathway",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://nptel.ac.in/internship",
    "overview": "NPTEL course performance and faculty-specific selection can lead to summer or winter research internships. Check eligible course and semester rules.",
    "aliases": [
      "NPTEL Summer/Winter Internships"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://nptel.ac.in/internship",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "isti-internships",
    "name": "India Science, Technology & Innovation Internships",
    "organization": "Government of India",
    "hub": "research-fellowships",
    "categoryLabel": "Research discovery directory",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.indiascienceandtechnology.gov.in/listingpage/internships?language=en",
    "overview": "National research opportunity discovery directory. Confirm each current opening with its host institution.",
    "aliases": [
      "India Science, Technology & Innovation Internships"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.indiascienceandtechnology.gov.in/listingpage/internships?language=en",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "isro-internship",
    "name": "ISRO Internship and Student Project Trainee",
    "organization": "ISRO",
    "hub": "internships",
    "categoryLabel": "Research and academic projects",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.isro.gov.in/Internship.html",
    "overview": "Centre-specific summer, winter and project training opportunities. Check the host centre's current conditions.",
    "aliases": [
      "ISRO Internship and Student Project Trainee"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.isro.gov.in/Internship.html",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "iirs-internship",
    "name": "IIRS External Student Internship",
    "organization": "ISRO IIRS",
    "hub": "research-fellowships",
    "categoryLabel": "Remote sensing research training",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.iirs.gov.in/content/external-student-internship/",
    "overview": "Research and project training in remote sensing and related disciplines; eligibility and dates depend on official notices.",
    "aliases": [
      "IIRS External Student Internship"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.iirs.gov.in/content/external-student-internship/",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "iitgn-srip",
    "name": "Summer Research Internship Programme",
    "organization": "IIT Gandhinagar",
    "hub": "research-fellowships",
    "categoryLabel": "Faculty-guided research",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://srip.iitgn.ac.in/info/",
    "overview": "Summer research projects with IIT Gandhinagar faculty for eligible undergraduate and master's students.",
    "aliases": [
      "Summer Research Internship Programme"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://srip.iitgn.ac.in/info/",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "iiser-pune-ssp",
    "name": "Summer Student Programmes",
    "organization": "IISER Pune",
    "hub": "research-fellowships",
    "categoryLabel": "Research experience",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.iiserpune.ac.in/SummerStudentProgrammes/",
    "overview": "Research projects for eligible students. Consult the current programme notice.",
    "aliases": [
      "Summer Student Programmes"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.iiserpune.ac.in/SummerStudentProgrammes/",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "icts-fellowship",
    "name": "S. N. Bhatt Memorial Excellence Fellowship",
    "organization": "ICTS-TIFR",
    "hub": "research-fellowships",
    "categoryLabel": "Summer research fellowship",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.icts.res.in/academic/summer-research-program",
    "overview": "Faculty-guided research for eligible science and engineering students.",
    "aliases": [
      "S. N. Bhatt Memorial Excellence Fellowship"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.icts.res.in/academic/summer-research-program",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "science-academies-srfp",
    "name": "Science Academies Summer Research Fellowship",
    "organization": "Indian Science Academies",
    "hub": "research-fellowships",
    "categoryLabel": "Summer fellowship",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.ias.ac.in/",
    "overview": "Joint research fellowship administered by the national science academies. Confirm the current cycle through their official announcement.",
    "aliases": [
      "Science Academies Summer Research Fellowship"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.ias.ac.in/",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "c4gt-dmp",
    "name": "Code for GovTech Dedicated Mentoring Program",
    "organization": "Code for GovTech",
    "hub": "open-source",
    "categoryLabel": "Digital public goods mentorship",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://app.codeforgovtech.in/",
    "overview": "Open-source mentoring focused on digital public goods. Check current cohort selection and project terms.",
    "aliases": [
      "Code for GovTech Dedicated Mentoring Program"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://app.codeforgovtech.in/",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "forage-simulations",
    "name": "Forage Job Simulations",
    "organization": "Forage",
    "hub": "virtual-experience",
    "categoryLabel": "Self-paced job simulation, not employment",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.theforage.com/simulations",
    "overview": "Explore employer-designed virtual tasks across technology, finance, consulting, law and other fields. Simulations are not internships or job offers.",
    "aliases": [
      "Forage Job Simulations"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.theforage.com/simulations",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "aicte-eduskills",
    "name": "AICTE EduSkills Virtual Internships",
    "organization": "AICTE / EduSkills",
    "hub": "virtual-experience",
    "categoryLabel": "Training cohort",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://internship.aicte-india.org/internships/eduskills",
    "overview": "Partner-led virtual learning and project cohorts; check actual host, eligibility, credentials and dates.",
    "aliases": [
      "AICTE EduSkills Virtual Internships"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://internship.aicte-india.org/internships/eduskills",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "barc-oces-dgfs",
    "name": "BARC OCES and DGFS",
    "organization": "BARC",
    "hub": "exam-to-career",
    "categoryLabel": "Scientific officer training and selection",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.barc.gov.in/careers/officers.html",
    "overview": "Scientific officer training and graduate fellowship routes, with cycle-specific selection and discipline requirements.",
    "aliases": [
      "BARC OCES and DGFS"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.barc.gov.in/careers/officers.html",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "powergrid-recruitment",
    "name": "POWERGRID Recruitment",
    "organization": "POWERGRID",
    "hub": "government-tech",
    "categoryLabel": "Public-sector recruitment directory",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://powergrid.in/en/job-opportunities",
    "overview": "Official recruitment notices, including selected GATE-linked and other recruitment pathways. Check individual advertisement.",
    "aliases": [
      "POWERGRID Recruitment"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://powergrid.in/en/job-opportunities",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "moef-internships",
    "name": "MoEFCC Internship Scheme",
    "organization": "Ministry of Environment, Forest and Climate Change",
    "hub": "internships",
    "categoryLabel": "Government internship scheme",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.portals.moef.gov.in/internship/eligibility",
    "overview": "Summer and winter internship scheme with official eligibility and application instructions.",
    "aliases": [
      "MoEFCC Internship Scheme"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.portals.moef.gov.in/internship/eligibility",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "csir-cdri-internships",
    "name": "CSIR-CDRI Internship Portal",
    "organization": "CSIR-CDRI",
    "hub": "research-fellowships",
    "categoryLabel": "Research training",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.cdri.res.in/SkillDevelopment_InternshipPortal",
    "overview": "Research training for general interns and eligible fellowship awardees.",
    "aliases": [
      "CSIR-CDRI Internship Portal"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.cdri.res.in/SkillDevelopment_InternshipPortal",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "ncs-career-schemes",
    "name": "National Career Service Career Schemes",
    "organization": "Ministry of Labour and Employment",
    "hub": "freshers",
    "categoryLabel": "Public career discovery directory",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://ncs.gov.in/careerSchemes",
    "overview": "Official career schemes and links to employment, apprenticeship and scholarship resources.",
    "aliases": [
      "National Career Service Career Schemes"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://ncs.gov.in/careerSchemes",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "aicte-career",
    "name": "AICTE Career Portal",
    "organization": "AICTE",
    "hub": "freshers",
    "categoryLabel": "Account-based career portal",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://student-career-portal.aicte-india.org/",
    "overview": "Career preparation, contests and opportunities. Account access may be required; no automatic extraction of private listings.",
    "aliases": [
      "AICTE Career Portal"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://student-career-portal.aicte-india.org/",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  },
  {
    "slug": "tcs-direct-nqt",
    "name": "TCS All India NQT Hiring",
    "organization": "Tata Consultancy Services",
    "hub": "exam-to-career",
    "categoryLabel": "Direct employer recruitment, separate from TCS iON score portal",
    "formatNote": "Official resource · Current availability not asserted",
    "url": "https://www.tcs.com/careers/india/tcs-all-india-nqt-hiring",
    "overview": "Direct TCS recruitment drive; batch, degree and application conditions are specific to each official notice.",
    "aliases": [
      "TCS All India NQT Hiring"
    ],
    "preparation": [
      "Read current official notice",
      "Check eligibility and dates",
      "Prepare required documents"
    ],
    "stepDetails": [
      {
        "label": "Read current official notice",
        "detail": "Confirm the actual cycle and application channel directly with the organizer."
      },
      {
        "label": "Check eligibility and dates",
        "detail": "Check degree, graduation year, location, experience and any qualification conditions in the notice."
      },
      {
        "label": "Prepare required documents",
        "detail": "Use only the organizer's stated application instructions."
      }
    ],
    "resources": [
      {
        "label": "Official resource",
        "url": "https://www.tcs.com/careers/india/tcs-all-india-nqt-hiring",
        "note": "Official discovery or preparation page; not evidence of a currently open application."
      }
    ]
  }
] satisfies RecurringProgram[],
];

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
        sourceHost !== host ||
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
