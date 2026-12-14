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
        detail: 'Apply directly to participating company notices, distinct from direct TCS drives.',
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
    url: 'https://internship.aicte-india.org/',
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
