import type { OpportunityRecord } from '@/lib/opportunities-data';
import { getIstCalendarDateKey } from '@/lib/opportunities-data';
import { hasRecordedVerificationEvidence, isLivePublicRecord } from '@/lib/catalogue/records';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';

export type CareerHubId = 'freshers' | 'exam-to-career' | 'government-tech' | 'open-source' | 'internships' | 'hackathons' | 'developer-programs' | 'virtual-experience' | 'research-fellowships' | 'scholarships' | 'apprenticeships';
export type CareerGuide = { title: string; subtitle: string; url: string; tag: string };

export const CAREER_HUBS: Record<
  CareerHubId,
  {
    code: string;
    title: string;
    lead: string;
    accent: string;
    intro: string;
    category: string;
    guides: CareerGuide[];
  }
> = {
  freshers: {
    code: 'D02.01',
    title: 'Fresher careers',
    lead: 'Your first',
    accent: 'chapter.',
    intro:
      'Separate off-campus drives, graduate cohorts, trainee tracks, and entry-level roles at a glance.',
    category: 'Jobs',
    guides: [
      {
        title: 'TCS graduate hiring',
        subtitle: 'Company recruitment drives and graduate roles.',
        url: 'https://www.tcs.com/careers/india',
        tag: 'Graduate hiring',
      },
      {
        title: 'National Career Service',
        subtitle: 'Explore employer listings and career services.',
        url: 'https://www.ncs.gov.in/',
        tag: 'Job directory',
      },
      {
        title: 'Graduate apprenticeships',
        subtitle: 'Industry training through NATS.',
        url: 'https://nats.education.gov.in/',
        tag: 'Apprenticeships',
      },
    ],
  },
  'exam-to-career': {
    code: 'D02.02',
    title: 'Exam to career',
    lead: 'Make your score',
    accent: 'count.',
    intro:
      'Follow how standardized exams, company drives, and national test scores turn into real shortlists.',
    category: 'Exam-based recruitment',
    guides: [
      {
        title: 'TCS iON NQT',
        subtitle: 'Scorecard accepted by participating employers; each role sets its own cutoffs.',
        url: 'https://www.tcsion.com/hub/national-qualifier-test/',
        tag: 'Score-based hiring',
      },
      {
        title: 'TCS company hiring',
        subtitle: 'Separate TCS recruitment drives; always check the direct TCS drive notice.',
        url: 'https://www.tcs.com/careers/india',
        tag: 'Company assessment',
      },
      {
        title: 'DRDO Scientist B',
        subtitle: 'Check discipline-specific GATE and RAC selection requirements.',
        url: 'https://rac.gov.in/',
        tag: 'GATE pathway',
      },
      {
        title: 'BARC OCES / DGFS',
        subtitle: 'Scientific officer training via GATE score or BARC online exam.',
        url: 'https://barc.gov.in/careers/recruitment.html',
        tag: 'Scientific careers',
      },
    ],
  },
  'government-tech': {
    code: 'D02.03',
    title: 'Government tech careers',
    lead: 'Build for the',
    accent: 'nation.',
    intro:
      'Start with your degree to inspect scientific, defence, banking IT, PSU, and public technology routes.',
    category: 'Government',
    guides: [
      {
        title: 'ISRO',
        subtitle: 'Scientist, engineer, and technical recruitment notices.',
        url: 'https://www.isro.gov.in/Careers.html',
        tag: 'Space & engineering',
      },
      {
        title: 'DRDO / RAC',
        subtitle: 'Scientist recruitment and discipline-specific selection.',
        url: 'https://rac.gov.in/',
        tag: 'Research & engineering',
      },
      {
        title: 'BARC',
        subtitle: 'Scientific officer training and technical recruitment.',
        url: 'https://barc.gov.in/careers/recruitment.html',
        tag: 'Science & technology',
      },
      {
        title: 'IBPS specialist officers',
        subtitle: 'Public-sector bank IT officer notices; verify exact degree rules.',
        url: 'https://www.ibps.in/',
        tag: 'Banking technology',
      },
      {
        title: 'POWERGRID',
        subtitle: 'Check graduate engineer and technical executive notices.',
        url: 'https://www.powergrid.in/',
        tag: 'Public sector',
      },
    ],
  },
  'open-source': {
    code: 'D02.04',
    title: 'Open source',
    lead: 'Build in',
    accent: 'the open.',
    intro:
      'Follow GSoC, Outreachy, LFX, and beginner contribution paths to turn pull requests into real mentorship and experience.',
    category: 'Open source',
    guides: [
      {
        title: 'Google Summer of Code',
        subtitle: 'Mentored open-source projects; not a Google employment program.',
        url: 'https://summerofcode.withgoogle.com/',
        tag: 'Mentorship',
      },
      {
        title: 'Outreachy',
        subtitle: 'Remote open-source internships with program-specific eligibility rules.',
        url: 'https://www.outreachy.org/',
        tag: 'Internship program',
      },
      {
        title: 'LFX Mentorship',
        subtitle: 'Linux Foundation project mentorship across cloud, kernel, and tooling.',
        url: 'https://lfx.linuxfoundation.org/tools/mentorship/',
        tag: 'Mentorship',
      },
      {
        title: 'Good First Issue',
        subtitle: 'Find beginner-friendly starter issues and read project contribution guides.',
        url: 'https://goodfirstissue.dev/',
        tag: 'Contribution directory',
      },
    ],
  },
  internships: {
    code: 'D02.05',
    title: 'Internship explorer',
    lead: 'Learn by',
    accent: 'doing.',
    intro:
      'Compare summer, winter, corporate, government, remote, and AICTE internship windows through one seasonal explorer.',
    category: 'Internships',
    guides: [
      {
        title: 'AICTE Internship Portal',
        subtitle: 'Explore verified student internship listings and institution notices.',
        url: 'https://internship.aicte-india.org/',
        tag: 'Internship directory',
      },
      {
        title: 'NPTEL internships',
        subtitle: 'Check current faculty-mentored research and learning internship notices.',
        url: 'https://nptel.ac.in/internship',
        tag: 'Academic experience',
      },
      {
        title: 'ISRO internships',
        subtitle: 'Verify institutional forwarding rules, dates, and student project guidelines.',
        url: 'https://www.isro.gov.in/InternshipAndProjects.html',
        tag: 'Government',
      },
      {
        title: 'Microsoft student careers',
        subtitle: 'Explore seasonal corporate internships and early-career university programs.',
        url: 'https://careers.microsoft.com/v2/global/en/students',
        tag: 'Corporate',
      },
    ],
  },
  hackathons: {
    code: 'D02.06',
    title: 'Hackathons & competitions',
    lead: 'Make something',
    accent: 'matter.',
    intro:
      'Start from the outcome you want: direct hiring, Pre-Placement Offers, internships, or verified prize pools.',
    category: 'Hackathons',
    guides: [
      {
        title: 'Smart India Hackathon',
        subtitle: 'National innovation problem statements; check each announced edition.',
        url: 'https://www.sih.gov.in/',
        tag: 'Innovation',
      },
      {
        title: 'Devpost',
        subtitle: 'Discover organizer-hosted hackathons, build tracks, and official rules.',
        url: 'https://devpost.com/hackathons',
        tag: 'Challenge directory',
      },
      {
        title: 'Unstop',
        subtitle: 'Explore campus competitions and hiring challenges; verify organizer terms.',
        url: 'https://unstop.com/',
        tag: 'Challenge directory',
      },
      {
        title: 'Kaggle competitions',
        subtitle: 'Applied data science challenges with documented rules and prize tiers.',
        url: 'https://www.kaggle.com/competitions',
        tag: 'Data science',
      },
    ],
  },
  'developer-programs': {
    code: 'D02.07',
    title: 'Developer programs',
    lead: 'Level up',
    accent: 'together.',
    intro:
      'Navigate Google Cloud Arcade, campus developer communities, ambassador tracks, and hands-on skill challenges.',
    category: 'Student programs',
    guides: [
      {
        title: 'Google Cloud Arcade',
        subtitle: 'Hands-on cloud challenges; rewards depend strictly on announced season rules.',
        url: 'https://www.cloudskillsboost.google/',
        tag: 'Cloud learning',
      },
      {
        title: 'Developer communities',
        subtitle: 'Discover campus GDG chapters, study jams, and local developer meetups.',
        url: 'https://developers.google.com/community/gdg',
        tag: 'Community',
      },
      {
        title: 'Ambassador programs',
        subtitle: 'Explore student leadership cohorts and check official enrollment eligibility.',
        url: 'https://studentambassadors.microsoft.com/',
        tag: 'Leadership',
      },
      {
        title: 'Learning challenges',
        subtitle: 'Structured technical learning tracks built for skills, not guaranteed hiring.',
        url: 'https://learn.microsoft.com/training/',
        tag: 'Skills',
      },
    ],
  },
  'virtual-experience': {
    code: 'D02.08',
    title: 'Virtual experience',
    lead: 'Try the work',
    accent: 'first.',
    intro:
      'Distinguish self-paced job simulations from supervised virtual internships, industry training, and guided projects.',
    category: 'Virtual experiences',
    guides: [
      {
        title: 'Job simulations',
        subtitle: 'Self-paced sample role tasks for practice, never employment or a real internship.',
        url: 'https://www.theforage.com/',
        tag: 'Practice only',
      },
      {
        title: 'Virtual internships',
        subtitle: 'Verify the host organization, named supervision, and actual internship terms.',
        url: 'https://internship.aicte-india.org/',
        tag: 'Supervised',
      },
      {
        title: 'Industry training',
        subtitle: 'Structured vendor labs and applied technical courses across networking and cloud.',
        url: 'https://www.netacad.com/',
        tag: 'Structured labs',
      },
      {
        title: 'Guided projects',
        subtitle: 'Scoped hands-on builds to strengthen your portfolio with inspectable proof.',
        url: 'https://www.skillsbuild.org/',
        tag: 'Portfolio',
      },
    ],
  },
  'research-fellowships': {
    code: 'D02.09',
    title: 'Research & fellowships',
    lead: 'Ask better',
    accent: 'questions.',
    intro:
      'Start from your degree to explore lab internships, academic research programs, fellowships, and explicitly funded grants.',
    category: 'Research',
    guides: [
      {
        title: 'Research internships',
        subtitle: 'Check institute semester standing, CGPA, and supervisor endorsement rules.',
        url: 'https://www.ias.ac.in/',
        tag: 'Lab experience',
      },
      {
        title: 'Academic programs',
        subtitle: 'Explore structured academic research training and institute reading cohorts.',
        url: 'https://www.iisc.ac.in/',
        tag: 'Research training',
      },
      {
        title: 'Fellowships',
        subtitle: 'National and institute fellowships vary by degree, discipline, and award terms.',
        url: 'https://www.anrf.gov.in/',
        tag: 'Research support',
      },
      {
        title: 'Funded research',
        subtitle: 'Verify documented monthly stipends, project grants, and lab disbursement terms.',
        url: 'https://www.csir.res.in/',
        tag: 'Explicit funding',
      },
    ],
  },
  scholarships: {
    code: 'D02.10',
    title: 'Scholarships',
    lead: 'Fund your',
    accent: 'future.',
    intro:
      'Compare national, state, merit, and income-based education funding, with clear official rules and zero assumed financial eligibility.',
    category: 'Scholarships',
    guides: [
      {
        title: 'National Scholarship Portal',
        subtitle: 'Central ministry, UGC, and AICTE-linked schemes; check scheme-specific income, course, and domicile criteria.',
        url: 'https://scholarships.gov.in/',
        tag: 'National schemes',
      },
      {
        title: 'State & Domicile Portals',
        subtitle: 'State-administered post-matric and technical scholarships; confirm residency, college nodal, and renewal norms.',
        url: 'https://scholarships.gov.in/',
        tag: 'State funding',
      },
      {
        title: 'AICTE Student Schemes',
        subtitle: 'Pragati, Saksham, and Swanath technical education awards; verify institutional approval and academic benchmarks.',
        url: 'https://www.aicte-india.org/schemes/students-development-schemes',
        tag: 'Merit & technical',
      },
      {
        title: 'Income & Need-Based Aid',
        subtitle: 'Means-tested and merit-cum-means grants; confirm annual family income ceilings and valid certificate formats directly.',
        url: 'https://scholarships.gov.in/',
        tag: 'Income-verified',
      },
    ],
  },
  apprenticeships: {
    code: 'D02.11',
    title: 'Apprenticeships',
    lead: 'Learn on',
    accent: 'the job.',
    intro:
      'Distinguish NATS, NAPS, graduate, and technician training routes with clear portal governance and qualification boundaries.',
    category: 'Apprenticeships',
    guides: [
      {
        title: 'NATS 2.0 Portal (MoE)',
        subtitle: 'National Apprenticeship Training Scheme for degree and engineering diploma graduates via Boards of Apprenticeship Training.',
        url: 'https://nats.education.gov.in/',
        tag: 'NATS · BoAT',
      },
      {
        title: 'NAPS Portal (MSDE)',
        subtitle: 'National Apprenticeship Promotion Scheme covering designated trades, optional trades, and employer contracts.',
        url: 'https://www.apprenticeshipindia.gov.in/',
        tag: 'NAPS · MSDE',
      },
      {
        title: 'Graduate Apprenticeship Track',
        subtitle: 'Supervised 1-year workplace training for engineering and non-engineering degree holders; confirm accepted disciplines per notice.',
        url: 'https://nats.education.gov.in/',
        tag: 'Graduate route',
      },
      {
        title: 'Technician & Trade Track',
        subtitle: 'Hands-on industrial and shop-floor training for engineering diploma, vocational, and ITI candidates.',
        url: 'https://www.apprenticeshipindia.gov.in/',
        tag: 'Technician route',
      },
    ],
  },
};

export const HUB_DEGREES = [
  'B.Tech / B.E.',
  'BCA',
  'B.Sc.',
  'MCA',
  'M.Sc.',
  'M.Tech / M.E.',
] as const;
export type HubDegree = (typeof HUB_DEGREES)[number];

export type FresherTrackId =
  | 'all'
  | 'off_campus'
  | 'graduate_program'
  | 'trainee'
  | 'entry_level';

export type FresherTrackInfo = {
  id: Exclude<FresherTrackId, 'all'>;
  index: string;
  label: string;
  cue: string;
  summary: string;
  entryBasis: string;
};

export const FRESHER_TRACKS: readonly FresherTrackInfo[] = [
  {
    id: 'off_campus',
    index: '01',
    label: 'Off-campus hiring',
    cue: 'Direct drives',
    summary:
      'Open-to-all hiring waves outside campus placement cells with batch-based registration.',
    entryBasis: 'Batch & assessment',
  },
  {
    id: 'graduate_program',
    index: '02',
    label: 'Graduate programs',
    cue: 'Structured cohorts',
    summary: 'Rotational engineering, analyst, and early-career graduate induction programs.',
    entryBasis: 'Degree cohort',
  },
  {
    id: 'trainee',
    index: '03',
    label: 'Trainee roles',
    cue: 'NATS & trainee',
    summary:
      'Apprenticeship and trainee tracks built around supervised skill ramp-up before full roles.',
    entryBasis: 'Training agreement',
  },
  {
    id: 'entry_level',
    index: '04',
    label: 'Entry-level jobs',
    cue: 'Full-time roles',
    summary:
      'Individual junior engineer, QA, systems, and analyst openings requiring 0 prior experience.',
    entryBasis: 'Skill screening',
  },
];

export type ExamPathwayId = 'all' | 'tcs_ion_nqt' | 'tcs_company' | 'gate';

export type ExamPathwayInfo = {
  id: Exclude<ExamPathwayId, 'all'>;
  index: string;
  title: string;
  kind: string;
  distinction: string;
  steps: readonly { label: string; detail: string }[];
  portalUrl: string;
  portalLabel: string;
};

export const EXAM_PATHWAYS: readonly ExamPathwayInfo[] = [
  {
    id: 'tcs_ion_nqt',
    index: '01',
    title: 'TCS iON NQT',
    kind: 'Score-based marketplace',
    distinction:
      'Produces a multi-employer scorecard. Applying to participating companies uses their individual cutoffs, not automatic TCS hiring.',
    steps: [
      { label: 'Appear in NQT', detail: 'Take cognitive or IT / subject assessment sections.' },
      { label: 'Receive scorecard', detail: 'Valid score generated on your TCS iON profile.' },
      { label: 'Apply to partners', detail: 'Target external job boards & NQT-accepting companies.' },
      { label: 'Company rounds', detail: 'Each employer runs its own coding test & interviews.' },
    ],
    portalUrl: 'https://www.tcsion.com/hub/national-qualifier-test/',
    portalLabel: 'TCS iON NQT Portal',
  },
  {
    id: 'tcs_company',
    index: '02',
    title: 'TCS recruitment',
    kind: 'Direct company drives',
    distinction:
      'Dedicated TCS hiring drives (separate from general paid iON NQT). Governed directly by TCS batch, CGPA, and backlog policies.',
    steps: [
      { label: 'Drive opens', detail: 'Monitor TCS NextStep / Careers official drive notice.' },
      { label: 'Check TCS rules', detail: 'Verify graduation year, academic marks & gap criteria.' },
      { label: 'Free TCS test', detail: 'Complete TCS-conducted aptitude & programming rounds.' },
      { label: 'Track interview', detail: 'Shortlists mapped to Ninja, Digital, or Prime bands.' },
    ],
    portalUrl: 'https://www.tcs.com/careers/india',
    portalLabel: 'TCS India Careers',
  },
  {
    id: 'gate',
    index: '03',
    title: 'GATE-based recruitment',
    kind: 'PSUs & scientific labs',
    distinction:
      'Uses your valid national GATE paper score as the shortlisting gateway for public-sector engineering cadres and research organizations.',
    steps: [
      { label: 'Write GATE paper', detail: 'Select discipline matching target organization rules.' },
      { label: 'Check PSU / lab window', detail: 'Apply separately on RAC, BARC, or PSU portals.' },
      { label: 'Score shortlisting', detail: 'Organizations publish category-wise shortlists.' },
      { label: 'Interview / medical', detail: 'Final offer after technical interview & document check.' },
    ],
    portalUrl: 'https://rac.gov.in/',
    portalLabel: 'DRDO RAC Portal',
  },
];

export type GovTechRouteId =
  | 'all'
  | 'scientific'
  | 'defence_rd'
  | 'banking_it'
  | 'psu'
  | 'digital_gov';

export type GovTechRouteInfo = {
  id: Exclude<GovTechRouteId, 'all'>;
  index: string;
  domain: string;
  title: string;
  agencies: string;
  referencedDegrees: readonly HubDegree[];
  selectionBasis: string;
  portalUrl: string;
};

export const GOV_TECH_ROUTES: readonly GovTechRouteInfo[] = [
  {
    id: 'scientific',
    index: '01',
    domain: 'Scientific & Space',
    title: 'Space, atomic & scientific research',
    agencies: 'ISRO · BARC OCES / DGFS · NRSC',
    referencedDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'M.Sc.'],
    selectionBasis: 'Written exam, GATE score, or scientific interview per notice.',
    portalUrl: 'https://www.isro.gov.in/Careers.html',
  },
  {
    id: 'defence_rd',
    index: '02',
    domain: 'Defence & Strategic R&D',
    title: 'Scientist & systems engineering',
    agencies: 'DRDO / RAC · BEL · HAL',
    referencedDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'M.Sc.'],
    selectionBasis: 'GATE score shortlisting or organization technical test.',
    portalUrl: 'https://rac.gov.in/',
  },
  {
    id: 'banking_it',
    index: '03',
    domain: 'Banking & Financial IT',
    title: 'Specialist IT & systems officers',
    agencies: 'IBPS SO (IT) · SBI SO · RBI',
    referencedDegrees: ['B.Tech / B.E.', 'MCA', 'B.Sc.', 'BCA'],
    selectionBasis:
      'Competitive prelims + IT mains + interview; check PG/certification notes for 3-year degrees.',
    portalUrl: 'https://www.ibps.in/',
  },
  {
    id: 'psu',
    index: '04',
    domain: 'PSU Technical',
    title: 'Graduate engineer & executive cadres',
    agencies: 'POWERGRID · NTPC · ONGC',
    referencedDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.'],
    selectionBasis: 'GATE discipline rank + group discussion / personal interview.',
    portalUrl: 'https://www.powergrid.in/',
  },
  {
    id: 'digital_gov',
    index: '05',
    domain: 'Digital Governance',
    title: 'Computing & public infrastructure',
    agencies: 'NIC / NIELIT · C-DAC',
    referencedDegrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'M.Sc.'],
    selectionBasis: 'Technical officer written screening or GATE/national test by post level.',
    portalUrl: 'https://www.nielit.gov.in/',
  },
];

export function matchesHubDegree(record: OpportunityRecord, degree: HubDegree): boolean {
  const aliases = degree.split(' / ').map((x) => x.toLowerCase().replace(/[^a-z]/g, ''));
  return (record.eligibleDegrees || []).some((value) => {
    const compact = value.toLowerCase().replace(/[^a-z]/g, '');
    return aliases.some(
      (alias) => compact === alias || (alias.length >= 3 && compact.startsWith(alias))
    );
  });
}

export function classifyFresherTrack(
  record: OpportunityRecord
): Exclude<FresherTrackId, 'all'> {
  const haystack = `${record.title} ${record.classification} ${record.summary} ${
    record.selectionProcess || ''
  }`.toLowerCase();
  if (/\b(trainee|apprentice|apprenticeship|nats)\b/.test(haystack)) return 'trainee';
  if (/\b(graduate\s*program|graduate\s*engineer|rotational|cohort|get\b)\b/.test(haystack))
    return 'graduate_program';
  if (/\b(off[- ]?campus|hiring\s*drive|walk[- ]?in)\b/.test(haystack)) return 'off_campus';
  return 'entry_level';
}

export function matchesExamPathway(
  record: OpportunityRecord,
  pathway: ExamPathwayId
): boolean {
  if (pathway === 'all') return true;
  const examText = `${record.requiredExam || ''} ${record.title} ${record.organization} ${
    record.summary
  }`;
  if (pathway === 'tcs_ion_nqt') {
    return /\b(ion\s*nqt|tcs\s*ion)\b/i.test(examText);
  }
  if (pathway === 'tcs_company') {
    const mentionsTcs = /\b(tcs|tata\s+consultancy)\b/i.test(examText);
    const purelyIonNqt =
      /\b(ion\s*nqt|tcs\s*ion)\b/i.test(record.requiredExam || '') &&
      !/\b(tcs|tata\s+consultancy)\b/i.test(record.organization);
    return mentionsTcs && !purelyIonNqt;
  }
  return /\bgate\b/i.test(examText);
}

export function classifyGovTechRoute(
  record: OpportunityRecord
): Exclude<GovTechRouteId, 'all'> {
  const haystack = `${record.organization} ${record.title} ${record.classification} ${
    record.summary
  }`.toLowerCase();
  if (/\b(isro|barc|nrsc|space|atomic|scientific\s+officer)\b/.test(haystack))
    return 'scientific';
  if (/\b(drdo|rac|bel|hal|defence|defense|aeronautical)\b/.test(haystack))
    return 'defence_rd';
  if (/\b(ibps|sbi|rbi|bank|banking|financial|nabard)\b/.test(haystack))
    return 'banking_it';
  if (/\b(powergrid|ntpc|ongc|bhel|gail|psu|grid)\b/.test(haystack)) return 'psu';
  return 'digital_gov';
}

export function isVirtualSimulationRecord(record: OpportunityRecord): boolean {
  const text = [
    record.title,
    record.organization,
    record.classification,
    record.summary,
    record.selectionProcess,
    record.sourceName,
    record.officialUrl,
  ]
    .filter(Boolean)
    .join(' ');
  return /\b(job\s+sim(?:ulation)?|simulations?|simulated\s+(?:[a-z]+\s+){0,2}(?:role|work|internship|job|experience)|forage)\b|theforage\.com/i.test(
    text
  );
}

export function hasDocumentedMonetaryFunding(record: OpportunityRecord): boolean {
  if (!['Stipend', 'Grant / Scholarship'].includes(record.compensationType)) return false;
  const raw = record.compensation?.trim() || '';
  if (!raw) return false;
  if (
    /\b(unknown|not\s+specified|not\s+disclosed|unpaid|unfunded|self[- ]?funded|no\s+(?:stipend|funding)|none|nil|tbd|tba|to\s+be\s+(?:announced|decided)|n\/a|varies|variable|certificate\s+only)\b/i.test(
      raw
    )
  ) {
    return false;
  }

  // Strip non-monetary duration and stage numbers before inspecting numeric monetary values
  const cleaned = raw
    .replace(/\b\d+(?:\.\d+)?\s*(?:weeks?|months?|days?|hours?|years?|semesters?)\b/gi, ' ')
    .replace(/\b(?:phase|round|cohort|batch|tier|level)\s*\d+\b/gi, ' ');

  const currencyPrefixPattern =
    /(?:₹|rs\.?|inr|usd|eur|gbp|\$|€|£)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi;
  const currencySuffixPattern =
    /\b([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:inr|usd|eur|gbp|rupees?|dollars?|lakhs?|lacs?|k\b|\/\s*(?:month|mo|annum|year|yr|week)\b|per\s+(?:month|annum|year|week)\b|p\.?m\.?\b|p\.?a\.?\b)/gi;

  const extractedAmounts: number[] = [];
  for (const pattern of [currencyPrefixPattern, currencySuffixPattern]) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(cleaned)) !== null) {
      const numeric = Number(match[1].replace(/,/g, ''));
      if (Number.isFinite(numeric)) extractedAmounts.push(numeric);
    }
  }

  return extractedAmounts.some((value) => value > 0);
}

export function matchesCareerHub(record: OpportunityRecord, hub: CareerHubId): boolean {
  const isSimulation = isVirtualSimulationRecord(record);
  if (hub === 'virtual-experience') return record.category === 'Virtual experiences';
  if (isSimulation) return false;
  if (hub === 'scholarships') return record.category === 'Scholarships';
  if (hub === 'apprenticeships') return record.category === 'Apprenticeships';

  if (hub === 'freshers')
    return (
      record.category === 'Jobs' &&
      (record.eligibleStages || []).some(
        (stage) =>
          stage === 'Final Year' ||
          stage === 'Recent Graduate' ||
          stage === 'Early Career (0-3 Yrs)'
      ) &&
      (record.minExperienceMonths ?? 0) === 0
    );
  if (hub === 'exam-to-career')
    return (
      ['Jobs', 'Government', 'Exam-based recruitment'].includes(record.category) &&
      !!record.requiredExam?.trim() &&
      !/^(none|unknown|not specified|n\/a)$/i.test(record.requiredExam.trim())
    );
  if (hub === 'developer-programs')
    return (
      record.category === 'Student programs' &&
      /\b(developer|ambassador|arcade|cloud|learning challenge|coding community)\b/i.test(
        record.title + ' ' + record.classification + ' ' + record.summary
      )
    );
  if (hub === 'research-fellowships')
    return record.category === 'Research' || record.category === 'Fellowships';
  if (hub === 'open-source') return record.category === 'Open source';
  if (hub === 'internships')
    return (
      record.category === 'Internships' ||
      (record.category === 'Research' &&
        /\binternship\b/i.test(record.title + ' ' + record.classification))
    );
  if (hub === 'hackathons')
    return record.category === 'Hackathons' || record.category === 'Competitions';
  return (
    record.category === 'Government' &&
    /\b(technolog(?:y|ical)|technical|engineer(?:ing)?|scientist|software|computer|\bIT\b|cyber|electronics|data science|informatics)\b/i.test(
      record.title + ' ' + record.classification
    )
  );
}

export function selectCareerHubOpenings(
  records: OpportunityRecord[],
  hub: CareerHubId,
  now = new Date()
): OpportunityRecord[] {
  return records
    .filter((record) => {
      if (
        !isLivePublicRecord(record) ||
        !hasRecordedVerificationEvidence(record) ||
        !matchesCareerHub(record, hub)
      )
        return false;
      const deadline = evaluateCanonicalDeadlineIntelligence({
        opportunity: record,
        referenceDateKey: getIstCalendarDateKey(now),
        referenceNowIso: now.toISOString(),
      });
      return deadline.isApplicationsOpen && !deadline.hasUncertainty;
    })
    .sort(
      (a, b) =>
        (Date.parse(a.deadline) || Number.MAX_SAFE_INTEGER) -
          (Date.parse(b.deadline) || Number.MAX_SAFE_INTEGER) ||
        a.title.localeCompare(b.title)
    );
}

export type ExperienceStepDetail = { label: string; detail: string };

export type ExperienceTrack = {
  id: string;
  index: string;
  label: string;
  cue: string;
  detail: string;
  summary: string;
  distinction: string;
  basis: string;
  portalUrl: string;
  portalLabel: string;
  steps: readonly string[];
  stepDetails: readonly ExperienceStepDetail[];
  employmentStatus?: string;
  referencedDegrees?: readonly HubDegree[];
};

export const EXPERIENCE_TRACKS: Partial<Record<CareerHubId, readonly ExperienceTrack[]>> = {
  'open-source': [
    {
      id: 'gsoc',
      index: '01',
      label: 'GSoC',
      cue: 'Mentored summer',
      detail: 'Mentored project contributions',
      summary:
        'Annual global open-source program matching contributors with mentoring organizations over summer coding terms.',
      distinction:
        'Projects run through participating mentoring organizations; check each org’s idea list and stipend rules. GSoC is not a Google employment program.',
      basis: 'Proposal + PRs',
      portalUrl: 'https://summerofcode.withgoogle.com/',
      portalLabel: 'Google Summer of Code',
      steps: ['Explore organizations', 'Read project ideas', 'Contribute', 'Submit proposal'],
      stepDetails: [
        {
          label: 'Explore organizations',
          detail: 'Shortlist active repositories aligned with your language and stack.',
        },
        {
          label: 'Read project ideas',
          detail: 'Review published project scopes and engage in maintainer channels.',
        },
        {
          label: 'Contribute',
          detail: 'Ship verified starter pull requests so mentors see your code quality.',
        },
        {
          label: 'Submit proposal',
          detail: 'Draft realistic weekly milestones backed by prior PR links.',
        },
      ],
    },
    {
      id: 'outreachy',
      index: '02',
      label: 'Outreachy',
      cue: 'Remote internship',
      detail: 'Open-source internship route',
      summary:
        'Structured 12-week paid remote internships supporting underrepresented contributors across engineering, design, and docs.',
      distinction:
        'Requires completing the initial eligibility application before joining the open contribution period; verify program rules on Outreachy.',
      basis: 'Eligibility + log',
      portalUrl: 'https://www.outreachy.org/',
      portalLabel: 'Outreachy Portal',
      steps: ['Check eligibility', 'Explore projects', 'Contribute', 'Apply'],
      stepDetails: [
        {
          label: 'Check eligibility',
          detail: 'Confirm time commitment and initial cohort eligibility window.',
        },
        {
          label: 'Explore projects',
          detail: 'Select approved mentoring communities matching your primary skills.',
        },
        {
          label: 'Contribute',
          detail: 'Complete and log consistent contributions with project mentors.',
        },
        {
          label: 'Apply',
          detail: 'Finalize your project timeline and submit your recorded contribution log.',
        },
      ],
    },
    {
      id: 'lfx',
      index: '03',
      label: 'LFX',
      cue: 'Cloud & systems',
      detail: 'Project mentorship',
      summary:
        'Spring, Summer, and Fall cohorts across CNCF, Kubernetes, Linux kernel, and open infrastructure foundations.',
      distinction:
        'Linux Foundation projects evaluate candidates per term with project-specific screening tasks and technical notes.',
      basis: 'Term cohorts',
      portalUrl: 'https://lfx.linuxfoundation.org/tools/mentorship/',
      portalLabel: 'LFX Mentorship',
      steps: ['Explore projects', 'Check requirements', 'Apply', 'Contribute'],
      stepDetails: [
        {
          label: 'Explore projects',
          detail: 'Compare Spring, Summer, and Fall mentorship listings across LF orgs.',
        },
        {
          label: 'Check requirements',
          detail: 'Review required systems languages, tooling, and pre-test briefs.',
        },
        {
          label: 'Apply',
          detail: 'Submit your resume, cover letter, and relevant repository links.',
        },
        {
          label: 'Contribute',
          detail: 'Complete starter upstream fixes or maintainer screening exercises.',
        },
      ],
    },
    {
      id: 'contribution',
      index: '04',
      label: 'First contribution',
      cue: 'Beginner path',
      detail: 'Learn by participating',
      summary:
        'Build verified public commit history year-round by solving curated starter issues before formal cohort windows open.',
      distinction:
        'Self-paced contribution route; read each repository’s CONTRIBUTING guide, style checks, and issue claims.',
      basis: 'Starter issues',
      portalUrl: 'https://goodfirstissue.dev/',
      portalLabel: 'Good First Issue',
      steps: ['Find an issue', 'Read guidelines', 'Discuss approach', 'Submit change'],
      stepDetails: [
        {
          label: 'Find an issue',
          detail: 'Pick an active repository filtered by language and beginner issue tags.',
        },
        {
          label: 'Read guidelines',
          detail: 'Set up tests locally and follow repo conventions and commit rules.',
        },
        {
          label: 'Discuss approach',
          detail: 'Ask maintainers briefly on the issue thread before writing large diffs.',
        },
        {
          label: 'Submit change',
          detail: 'Open a clean pull request with test output and address review notes.',
        },
      ],
    },
  ],
  internships: [
    {
      id: 'summer',
      index: '01',
      label: 'Summer',
      cue: 'May – Jul',
      detail: 'Seasonal placements',
      summary:
        'Major engineering, product, and research cohorts opening 3–6 months ahead of summer academic breaks.',
      distinction:
        'Competitive summer roles close weeks ahead of term start; confirm break alignment and college attendance rules.',
      basis: '8–12 weeks',
      portalUrl: 'https://careers.microsoft.com/v2/global/en/students',
      portalLabel: 'Student Internships',
      steps: ['Check dates', 'Review degree rules', 'Prepare resume', 'Apply'],
      stepDetails: [
        {
          label: 'Check dates',
          detail: 'Verify internship duration fits your academic summer break window.',
        },
        {
          label: 'Review degree rules',
          detail: 'Check graduating batch, semester standing, and branch constraints.',
        },
        {
          label: 'Prepare resume',
          detail: 'Highlight projects, systems work, and relevant coursework concisely.',
        },
        {
          label: 'Apply',
          detail: 'Submit directly through the official company or institutional portal.',
        },
      ],
    },
    {
      id: 'winter',
      index: '02',
      label: 'Winter',
      cue: 'Dec – Jan',
      detail: 'Short seasonal programs',
      summary:
        'Focused winter internships, industrial sprints, and final-semester cohorts aligned with year-end breaks.',
      distinction:
        'Confirm minimum tenure: some winter listings span 4–8 weeks while 6-month tracks target final-semester students.',
      basis: '4–8 weeks / 6m',
      portalUrl: 'https://nptel.ac.in/internship',
      portalLabel: 'Academic Internships',
      steps: ['Check dates', 'Review degree rules', 'Prepare resume', 'Apply'],
      stepDetails: [
        {
          label: 'Check dates',
          detail: 'Confirm short winter break versus 6-month final-semester terms.',
        },
        {
          label: 'Review degree rules',
          detail: 'Verify credit transfer or college permission requirements.',
        },
        {
          label: 'Prepare resume',
          detail: 'Tailor portfolio demos and core coursework to the target role.',
        },
        {
          label: 'Apply',
          detail: 'Complete organizer registration before the seasonal intake closes.',
        },
      ],
    },
    {
      id: 'corporate',
      index: '03',
      label: 'Corporate',
      cue: 'Industry teams',
      detail: 'Company-based experience',
      summary:
        'Structured software, analytics, hardware, and product internships embedded within industry engineering teams.',
      distinction:
        'Selection depends on online assessments, technical interviews, and verified role eligibility, never inferred.',
      basis: 'Role screening',
      portalUrl: 'https://careers.microsoft.com/v2/global/en/students',
      portalLabel: 'Corporate Student Roles',
      steps: ['Explore teams', 'Review role', 'Prepare resume', 'Apply'],
      stepDetails: [
        {
          label: 'Explore teams',
          detail: 'Compare backend, frontend, ML, embedded, or analyst tracks.',
        },
        {
          label: 'Review role',
          detail: 'Inspect required tech stack, work mode, and listed batch window.',
        },
        {
          label: 'Prepare resume',
          detail: 'Quantify project outcomes and align skills to the job description.',
        },
        {
          label: 'Apply',
          detail: 'Track coding test invitations and technical interview rounds.',
        },
      ],
    },
    {
      id: 'government',
      index: '04',
      label: 'Government',
      cue: 'Public labs',
      detail: 'Institutional internships',
      summary:
        'Student project training and research internships across ISRO centres, DRDO labs, BARC, and public ministries.',
      distinction:
        'Typically requires institutional forwarding / NOC, percentage minimums, and strict notice windows.',
      basis: 'Institute NOC',
      portalUrl: 'https://www.isro.gov.in/InternshipAndProjects.html',
      portalLabel: 'ISRO Internships',
      steps: ['Check notice', 'Confirm eligibility', 'Gather documents', 'Apply'],
      stepDetails: [
        {
          label: 'Check notice',
          detail: 'Read centre-specific application windows and discipline quotas.',
        },
        {
          label: 'Confirm eligibility',
          detail: 'Verify semester completed, CGPA / percentage, and nationality terms.',
        },
        {
          label: 'Gather documents',
          detail: 'Arrange college bonafide certificate, transcripts, and NOC early.',
        },
        {
          label: 'Apply',
          detail: 'Submit through the designated lab or ministry application channel.',
        },
      ],
    },
    {
      id: 'remote',
      index: '05',
      label: 'Remote',
      cue: 'Work mode',
      detail: 'Explicit remote work mode',
      summary:
        'Filters strictly for verified internship openings whose published work mode is explicitly recorded as Remote.',
      distinction:
        'EligibleIQ never guesses remote flexibility; hybrid or unspecified locations are excluded from this filter.',
      basis: 'Remote verified',
      portalUrl: 'https://internship.aicte-india.org/',
      portalLabel: 'Explore Remote Notices',
      steps: ['Check location rules', 'Review role', 'Prepare portfolio', 'Apply'],
      stepDetails: [
        {
          label: 'Check location rules',
          detail: 'Confirm country, timezone overlap, and equipment expectations.',
        },
        {
          label: 'Review role',
          detail: 'Verify weekly hour commitments alongside university classes.',
        },
        {
          label: 'Prepare portfolio',
          detail: 'Ensure live project links, GitHub repos, and documentation are ready.',
        },
        {
          label: 'Apply',
          detail: 'Submit via the verified official application URL and track deadlines.',
        },
      ],
    },
    {
      id: 'aicte',
      index: '06',
      label: 'AICTE',
      cue: 'National portal',
      detail: 'Portal-linked programs',
      summary:
        'Verified student internships published or linked through the national AICTE internship directory.',
      distinction:
        'Check organizer details, stipend transparency, and academic credit recognition directly on the official notice.',
      basis: 'Portal-linked',
      portalUrl: 'https://internship.aicte-india.org/',
      portalLabel: 'AICTE Internship Portal',
      steps: ['Explore notices', 'Check provider', 'Confirm requirements', 'Apply'],
      stepDetails: [
        {
          label: 'Explore notices',
          detail: 'Browse active listings verified through AICTE-affiliated tracks.',
        },
        {
          label: 'Check provider',
          detail: 'Confirm host organization identity, domain, and mentorship terms.',
        },
        {
          label: 'Confirm requirements',
          detail: 'Review semester window, duration, and certificate/credit rules.',
        },
        {
          label: 'Apply',
          detail: 'Complete registration using verified student academic details.',
        },
      ],
    },
  ],
  hackathons: [
    {
      id: 'hiring',
      index: '01',
      label: 'Hiring challenges',
      cue: 'Direct hiring',
      detail: 'Explicit recruitment outcome',
      summary:
        'Company-backed coding and build challenges whose published rules link directly to interview shortlists or full-time roles.',
      distinction:
        'Matches verified challenges explicitly stating recruitment, hiring challenge, or job offer pathways in official terms.',
      basis: 'Hiring tracks',
      portalUrl: 'https://unstop.com/',
      portalLabel: 'Unstop Hiring Drives',
      steps: ['Read rules', 'Register', 'Compete', 'Check selection'],
      stepDetails: [
        {
          label: 'Read rules',
          detail: 'Confirm eligible graduation years, degrees, and hiring track terms.',
        },
        {
          label: 'Register',
          detail: 'Verify profile details before registration closes.',
        },
        {
          label: 'Compete',
          detail: 'Complete coding rounds or submit your working product prototype.',
        },
        {
          label: 'Check selection',
          detail: 'Track official interview shortlists announced by the organizer.',
        },
      ],
    },
    {
      id: 'ppo',
      index: '02',
      label: 'PPO opportunities',
      cue: 'Pre-placement',
      detail: 'Explicit PPO availability',
      summary:
        'Flagship corporate competitions offering verified Pre-Placement Offer or PPI evaluation tracks to top finalists.',
      distinction:
        'Shown strictly when verified catalogue records explicitly record Pre-Placement Offer availability, never assumed.',
      basis: 'Verified PPO',
      portalUrl: 'https://unstop.com/',
      portalLabel: 'Verify PPO Rules',
      steps: ['Review terms', 'Register', 'Compete', 'Check selection'],
      stepDetails: [
        {
          label: 'Review terms',
          detail: 'Verify exact PPO / PPI cutoff criteria and cohort batch rules.',
        },
        {
          label: 'Register',
          detail: 'Form an eligible team matching institution or degree limits.',
        },
        {
          label: 'Compete',
          detail: 'Deliver round-by-round prototypes, architecture decks, or code.',
        },
        {
          label: 'Check selection',
          detail: 'Confirm finalist evaluation and official PPI / PPO communications.',
        },
      ],
    },
    {
      id: 'internship',
      index: '03',
      label: 'Internship opportunities',
      cue: 'Team cohorts',
      detail: 'Internship-linked challenges',
      summary:
        'Build sprints and national innovation contests linked directly to summer or semester internship interviews.',
      distinction:
        'Verify whether internship interviews apply to individual contributors or entire winning teams.',
      basis: 'Intern track',
      portalUrl: 'https://www.sih.gov.in/',
      portalLabel: 'Smart India Hackathon',
      steps: ['Read rules', 'Build', 'Submit', 'Check selection'],
      stepDetails: [
        {
          label: 'Read rules',
          detail: 'Inspect internship eligibility rules, batch limits, and team roles.',
        },
        {
          label: 'Build',
          detail: 'Ship a clean working solution addressing the chosen problem statement.',
        },
        {
          label: 'Submit',
          detail: 'Include demo video, source repository, and documentation on time.',
        },
        {
          label: 'Check selection',
          detail: 'Monitor organizer portals for internship interview invitations.',
        },
      ],
    },
    {
      id: 'prize',
      index: '04',
      label: 'Prize challenges',
      cue: 'Verified pool',
      detail: 'Documented prize pool',
      summary:
        'Open innovation, AI, and global build competitions displaying a documented and verified monetary prize pool.',
      distinction:
        'Only competitions with a verified Prize Pool compensation type and explicit amount match this outcome.',
      basis: 'Prize pool',
      portalUrl: 'https://devpost.com/hackathons',
      portalLabel: 'Devpost Challenges',
      steps: ['Check rewards', 'Register', 'Submit', 'Check results'],
      stepDetails: [
        {
          label: 'Check rewards',
          detail: 'Verify prize breakdown, track awards, and tax / payout eligibility.',
        },
        {
          label: 'Register',
          detail: 'Confirm solo or team eligibility under official challenge rules.',
        },
        {
          label: 'Submit',
          detail: 'Upload working project, license info, and judging walkthrough.',
        },
        {
          label: 'Check results',
          detail: 'Review official judging criteria and published winner announcements.',
        },
      ],
    },
  ],
  'developer-programs': [
    {
      id: 'arcade',
      index: '01',
      label: 'Google Cloud Arcade',
      cue: 'Cloud learning',
      detail: 'Hands-on cloud lab sprints',
      summary:
        'Season-based Google Cloud lab sprints earning verifiable skill badges and Arcade points across cloud and AI tracks.',
      distinction:
        'Learning-focused seasonal program; milestone rewards and facilitator cohorts depend strictly on announced season rules.',
      basis: 'Lab badges',
      portalUrl: 'https://www.cloudskillsboost.google/',
      portalLabel: 'Google Cloud Skills Boost',
      steps: ['Choose a learning path', 'Complete labs', 'Check challenge rules', 'Track progress'],
      stepDetails: [
        {
          label: 'Choose a learning path',
          detail: 'Enroll in the current Arcade season track matching your cloud level.',
        },
        {
          label: 'Complete labs',
          detail: 'Finish hands-on cloud quests and verifiable skill badge checks.',
        },
        {
          label: 'Check challenge rules',
          detail: 'Confirm point tiers, cutoffs, and regional reward terms on the portal.',
        },
        {
          label: 'Track progress',
          detail: 'Share verified public skill badge profiles on your portfolio.',
        },
      ],
    },
    {
      id: 'community',
      index: '02',
      label: 'Developer communities',
      cue: 'Local chapters',
      detail: 'Campus & city developer groups',
      summary:
        'Campus developer clubs, study jams, and local engineering chapters hosting workshops, code-alongs, and demo days.',
      distinction:
        'Communities build peer momentum and public technical craft; open participation, not formal employment.',
      basis: 'Peer chapters',
      portalUrl: 'https://developers.google.com/community/gdg',
      portalLabel: 'Google Developer Groups',
      steps: ['Find a group', 'Attend events', 'Build together', 'Share learning'],
      stepDetails: [
        {
          label: 'Find a group',
          detail: 'Locate an active GDG chapter, campus club, or city engineering meetup.',
        },
        {
          label: 'Attend events',
          detail: 'Join study jams, architecture talks, and hands-on build sessions.',
        },
        {
          label: 'Build together',
          detail: 'Collaborate with peers on demos, starter issues, or weekend sprints.',
        },
        {
          label: 'Share learning',
          detail: 'Publish concise talk notes, repos, or lightning demos for others.',
        },
      ],
    },
    {
      id: 'ambassador',
      index: '03',
      label: 'Ambassador programs',
      cue: 'Leadership',
      detail: 'Student campus advocacy',
      summary:
        'Student leadership tracks where learners run technical workshops, mentor peers, and host campus developer events.',
      distinction:
        'Ambassador cohorts open on set academic cycles with specific enrollment criteria, never an employment contract.',
      basis: 'Campus lead',
      portalUrl: 'https://studentambassadors.microsoft.com/',
      portalLabel: 'Student Ambassadors',
      steps: ['Read requirements', 'Build a portfolio', 'Apply if open', 'Participate'],
      stepDetails: [
        {
          label: 'Read requirements',
          detail: 'Confirm university enrollment, age rules, and current cohort windows.',
        },
        {
          label: 'Build a portfolio',
          detail: 'Document technical workshops, guides, or projects you have shared.',
        },
        {
          label: 'Apply if open',
          detail: 'Submit authentic community examples through the official program site.',
        },
        {
          label: 'Participate',
          detail: 'Host campus sessions, mentor beginners, and stay active each term.',
        },
      ],
    },
    {
      id: 'learning',
      index: '04',
      label: 'Learning challenges',
      cue: 'Skill sprints',
      detail: 'Structured module sprints',
      summary:
        'Time-bound cloud, security, and software engineering challenges pairing guided modules with practical sandbox labs.',
      distinction:
        'Built to accelerate applied fundamentals and verified completion records; never implies guaranteed placement.',
      basis: 'Skill modules',
      portalUrl: 'https://learn.microsoft.com/training/',
      portalLabel: 'Microsoft Learn',
      steps: ['Choose a skill', 'Practice', 'Complete modules', 'Review progress'],
      stepDetails: [
        {
          label: 'Choose a skill',
          detail: 'Pick one focused track such as cloud architecture, AI, or DevOps.',
        },
        {
          label: 'Practice',
          detail: 'Work through interactive sandboxes and lab checks thoroughly.',
        },
        {
          label: 'Complete modules',
          detail: 'Finish challenge milestones before the published cohort date.',
        },
        {
          label: 'Review progress',
          detail: 'Turn completed concepts into one original repository project.',
        },
      ],
    },
  ],
  'virtual-experience': [
    {
      id: 'simulation',
      index: '01',
      label: 'Job simulations',
      cue: 'Practice only',
      detail: 'Self-paced sample role tasks',
      summary:
        'Short, self-paced sample briefs modeled on real team deliverables so you can test a role before applying.',
      distinction:
        'Job simulations are self-paced practice exercises, never employment, never a real internship, and never a hiring offer.',
      basis: 'Not employment',
      employmentStatus: 'Self-paced simulation · Not employment',
      portalUrl: 'https://www.theforage.com/',
      portalLabel: 'Forage Simulations',
      steps: ['Choose a role', 'Review brief', 'Complete tasks', 'Reflect on skills'],
      stepDetails: [
        {
          label: 'Choose a role',
          detail: 'Pick engineering, analytics, security, or product briefs to sample.',
        },
        {
          label: 'Review brief',
          detail: 'Read sample prompts and expected outputs before starting.',
        },
        {
          label: 'Complete tasks',
          detail: 'Submit sample code or analysis and compare against model answers.',
        },
        {
          label: 'Reflect on skills',
          detail: 'List accurately under projects or coursework, never as employment.',
        },
      ],
    },
    {
      id: 'virtual-internship',
      index: '02',
      label: 'Virtual internships',
      cue: 'Supervised',
      detail: 'Remote mentored internships',
      summary:
        'Genuine remote internships hosted by an identifiable organization with clear mentor review, duration, and deliverables.',
      distinction:
        'Strictly separated from simulations: always verify the host organization, named supervision, and official offer letter.',
      basis: 'Verify sponsor',
      employmentStatus: 'Mentored internship · Verify provider',
      portalUrl: 'https://internship.aicte-india.org/',
      portalLabel: 'AICTE Internships',
      steps: ['Inspect provider', 'Check eligibility', 'Apply if open', 'Complete tasks'],
      stepDetails: [
        {
          label: 'Inspect provider',
          detail: 'Confirm the hosting employer, mentor oversight, and official domain.',
        },
        {
          label: 'Check eligibility',
          detail: 'Verify degree standing, weekly hours, and college credit rules.',
        },
        {
          label: 'Apply if open',
          detail: 'Apply directly on the official portal with resume and project links.',
        },
        {
          label: 'Complete tasks',
          detail: 'Deliver supervised milestones and retain official completion records.',
        },
      ],
    },
    {
      id: 'industry',
      index: '03',
      label: 'Industry training',
      cue: 'Structured labs',
      detail: 'Vendor-backed technical courses',
      summary:
        'Industry-authored technical curricula combining networking simulators, cloud labs, and hands-on domain assessments.',
      distinction:
        'Structured training builds verified technical skills and certificates without representing paid employment.',
      basis: 'Vendor labs',
      employmentStatus: 'Training curriculum · Not employment',
      portalUrl: 'https://www.netacad.com/',
      portalLabel: 'Cisco NetAcad',
      steps: ['Choose topic', 'Practice labs', 'Build a project', 'Review progress'],
      stepDetails: [
        {
          label: 'Choose topic',
          detail: 'Select networking, cybersecurity, cloud, or software foundations.',
        },
        {
          label: 'Practice labs',
          detail: 'Work through simulated lab setups and module assessments.',
        },
        {
          label: 'Build a project',
          detail: 'Apply lab concepts to a clean, reproducible portfolio demo.',
        },
        {
          label: 'Review progress',
          detail: 'Record verified training credentials accurately on your resume.',
        },
      ],
    },
    {
      id: 'project',
      index: '04',
      label: 'Guided projects',
      cue: 'Portfolio proof',
      detail: 'Scoped hands-on builds',
      summary:
        'Scoped step-by-step project briefs turning coursework into inspectable source repositories, demos, and documentation.',
      distinction:
        'Guided projects demonstrate practical execution; present them transparently as projects rather than jobs.',
      basis: 'Ship artifact',
      employmentStatus: 'Guided project · Portfolio proof',
      portalUrl: 'https://www.skillsbuild.org/',
      portalLabel: 'IBM SkillsBuild',
      steps: ['Choose project', 'Plan work', 'Build', 'Document'],
      stepDetails: [
        {
          label: 'Choose project',
          detail: 'Pick a scoped build aligned with the engineering roles you target.',
        },
        {
          label: 'Plan work',
          detail: 'Break architecture, milestones, and test cases into clear steps.',
        },
        {
          label: 'Build',
          detail: 'Implement cleanly with versioned commits and reproducible setup.',
        },
        {
          label: 'Document',
          detail: 'Write a crisp README covering design trade-offs and demo visuals.',
        },
      ],
    },
  ],
  'research-fellowships': [
    {
      id: 'research-internship',
      index: '01',
      label: 'Research internships',
      cue: 'Lab experience',
      detail: 'Faculty-supervised lab terms',
      summary:
        'Summer or semester laboratory placements under faculty investigators at IITs, IISc, IISERs, and national labs.',
      distinction:
        'Lab seats depend on semester standing, academic transcripts, and supervisor availability; verify each institute circular.',
      basis: 'Faculty lab',
      referencedDegrees: ['B.Tech / B.E.', 'B.Sc.', 'MCA', 'M.Sc.', 'M.Tech / M.E.'],
      portalUrl: 'https://www.ias.ac.in/',
      portalLabel: 'IASc Research Portal',
      steps: ['Find lab', 'Review notice', 'Prepare materials', 'Apply'],
      stepDetails: [
        {
          label: 'Find lab',
          detail: 'Shortlist faculty groups actively publishing in your target topic.',
        },
        {
          label: 'Review notice',
          detail: 'Verify minimum semester, CGPA cutoffs, and portal deadlines.',
        },
        {
          label: 'Prepare materials',
          detail: 'Draft a focused statement of purpose, CV, and referee contacts.',
        },
        {
          label: 'Apply',
          detail: 'Submit through the official institute or academy fellowship portal.',
        },
      ],
    },
    {
      id: 'academic',
      index: '02',
      label: 'Academic programs',
      cue: 'Research training',
      detail: 'Structured research cohorts',
      summary:
        'Institute-hosted research schools, reading tracks, and structured undergraduate or postgraduate research cohorts.',
      distinction:
        'Curricula and accepted qualifications vary widely across departments; never assume cross-branch eligibility.',
      basis: 'Cohort track',
      referencedDegrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.'],
      portalUrl: 'https://www.iisc.ac.in/',
      portalLabel: 'IISc Portal',
      steps: ['Explore themes', 'Check qualifications', 'Prepare statement', 'Apply'],
      stepDetails: [
        {
          label: 'Explore themes',
          detail: 'Align research school tracks with your coursework and interests.',
        },
        {
          label: 'Check qualifications',
          detail: 'Confirm undergraduate versus postgraduate degree prerequisites.',
        },
        {
          label: 'Prepare statement',
          detail: 'Describe technical foundations and concrete questions to explore.',
        },
        {
          label: 'Apply',
          detail: 'Upload academic endorsements and complete official registration.',
        },
      ],
    },
    {
      id: 'fellowship',
      index: '03',
      label: 'Fellowships',
      cue: 'Research support',
      detail: 'Multi-month research awards',
      summary:
        'National and institutional fellowships supporting independent study, thesis work, or early-stage doctoral research.',
      distinction:
        'Award rules vary by degree level, qualifying exams (GATE/NET), and host endorsement; check the official scheme brief.',
      basis: 'Award terms',
      referencedDegrees: ['B.Tech / B.E.', 'MCA', 'M.Sc.', 'M.Tech / M.E.'],
      portalUrl: 'https://www.anrf.gov.in/',
      portalLabel: 'ANRF Schemes',
      steps: ['Find scheme', 'Review eligibility', 'Prepare proposal', 'Apply'],
      stepDetails: [
        {
          label: 'Find scheme',
          detail: 'Compare national agency and institute fellowships for your degree.',
        },
        {
          label: 'Review eligibility',
          detail: 'Check degree completion, GATE/NET scores, and host requirements.',
        },
        {
          label: 'Prepare proposal',
          detail: 'Outline problem statement, methodology, and realistic milestones.',
        },
        {
          label: 'Apply',
          detail: 'Submit endorsed forms and reference letters on the official portal.',
        },
      ],
    },
    {
      id: 'funded',
      index: '04',
      label: 'Funded research',
      cue: 'Explicit funding',
      detail: 'Documented stipends & grants',
      summary:
        'Filters strictly for verified research placements and fellowships displaying a documented monetary stipend or grant.',
      distinction:
        'Funding is never inferred: listings marked unpaid, unspecified, TBD, or without a numeric amount are strictly excluded.',
      basis: 'Verified grant',
      referencedDegrees: ['B.Tech / B.E.', 'B.Sc.', 'M.Sc.', 'M.Tech / M.E.'],
      portalUrl: 'https://www.csir.res.in/',
      portalLabel: 'CSIR Official Portal',
      steps: ['Check funding', 'Review terms', 'Prepare documents', 'Apply'],
      stepDetails: [
        {
          label: 'Check funding',
          detail: 'Inspect published monthly stipend, grant amount, and travel terms.',
        },
        {
          label: 'Review terms',
          detail: 'Confirm tenure, progress reviews, and institutional disbursement rules.',
        },
        {
          label: 'Prepare documents',
          detail: 'Assemble transcripts, supervisor approval, and qualifying scorecards.',
        },
        {
          label: 'Apply',
          detail: 'Submit directly through the official funding body or lab portal.',
        },
      ],
    },
  ],
  scholarships: [
    {
      id: 'merit',
      index: '01',
      label: 'Merit awards',
      cue: 'Academic record',
      detail: 'Awarded against published board, university, or national exam benchmarks.',
      summary: 'Recognizes strong academic scores, institutional rank, or approved technical stream performance.',
      distinction:
        'Merit awards evaluate published marks, percentile thresholds, or course accreditation, and some schemes still include an income ceiling, so always confirm both academic and financial clauses.',
      basis: 'Published academic cutoffs',
      employmentStatus: 'Academic criteria · Verify notice rules',
      portalUrl: 'https://www.aicte-india.org/schemes/students-development-schemes',
      portalLabel: 'Explore AICTE schemes',
      steps: ['Check scheme cutoff', 'Confirm institute code', 'Gather transcripts', 'Submit & track'],
      stepDetails: [
        { label: 'Check scheme cutoff', detail: 'Verify board/CGPA threshold and accepted degree streams.' },
        { label: 'Confirm institute code', detail: 'Ensure your college is registered on AISHE/NSP or AICTE.' },
        { label: 'Gather transcripts', detail: 'Prepare verified mark sheets, admission receipt, and ID.' },
        { label: 'Submit & track', detail: 'Complete student submission and institute nodal verification.' },
      ],
    },
    {
      id: 'need',
      index: '02',
      label: 'Income-based aid',
      cue: 'Means-tested',
      detail: 'Support tied to official family income ceilings and valid authority certificates.',
      summary: 'Covers tuition or maintenance for students meeting scheme-defined household income rules.',
      distinction:
        'EligibleIQ never infers financial eligibility. Income ceilings, issuing authorities, renewal conditions, and non-overlap rules must be verified directly in the official scheme notice.',
      basis: 'Documented income rules',
      employmentStatus: 'Never inferred · Official verification required',
      portalUrl: 'https://scholarships.gov.in/',
      portalLabel: 'Visit National Scholarship Portal',
      steps: ['Verify income ceiling', 'Obtain valid certificate', 'Check bank seeding', 'Submit via portal'],
      stepDetails: [
        { label: 'Verify income ceiling', detail: 'Read the exact annual household income limit for the current year.' },
        { label: 'Obtain valid certificate', detail: 'Use a certificate issued by the state-authorized revenue office.' },
        { label: 'Check bank seeding', detail: 'Confirm Aadhaar-seeded bank account rules if DBT applies.' },
        { label: 'Submit via portal', detail: 'Apply before the official deadline and retain the receipt.' },
      ],
    },
    {
      id: 'national',
      index: '03',
      label: 'National schemes',
      cue: 'Central ministries',
      detail: 'Central Sector, UGC, AICTE, and ministry-backed programs hosted on national portals.',
      summary: 'Pan-India public scholarships across central ministries, technical councils, and statutory bodies.',
      distinction:
        'National schemes run on centrally published calendars with strict one-time registration (OTR), institutional nodal verification, and DBT disbursement rules.',
      basis: 'Central calendar & OTR',
      employmentStatus: 'Central funding · Scheme-specific rules',
      portalUrl: 'https://scholarships.gov.in/',
      portalLabel: 'Open NSP central directory',
      steps: ['Complete OTR', 'Select central scheme', 'Upload proofs', 'Nodal verification'],
      stepDetails: [
        { label: 'Complete OTR', detail: 'Generate your One-Time Registration ID on the official portal.' },
        { label: 'Select central scheme', detail: 'Match course level, ministry scope, and fresh vs. renewal status.' },
        { label: 'Upload proofs', detail: 'Attach bonafide, fee structure, and required category/income records.' },
        { label: 'Nodal verification', detail: 'Track approval from Institute Nodal Officer to ministry sanction.' },
      ],
    },
    {
      id: 'state',
      index: '04',
      label: 'State schemes',
      cue: 'Domicile & state',
      detail: 'Post-matric, tuition reimbursement, and regional technical schemes by state.',
      summary: 'Funding administered by state governments with domicile, institution, and category rules.',
      distinction:
        'State scholarships require state residency/domicile proofs and often run on dedicated state portals or state sections of NSP with distinct application windows.',
      basis: 'Domicile & state calendar',
      employmentStatus: 'State administered · Domicile rules apply',
      portalUrl: 'https://scholarships.gov.in/',
      portalLabel: 'Check NSP state schemes',
      steps: ['Confirm domicile rule', 'Locate state portal', 'Verify college mapping', 'Submit & renew'],
      stepDetails: [
        { label: 'Confirm domicile rule', detail: 'Check whether your home state or study state governs the scheme.' },
        { label: 'Locate state portal', detail: 'Verify if the scheme uses NSP or a dedicated state scholarship portal.' },
        { label: 'Verify college mapping', detail: 'Confirm your institute and course code appear in the state list.' },
        { label: 'Submit & renew', detail: 'Complete fresh submission and note annual renewal attendance rules.' },
      ],
    },
  ],
  apprenticeships: [
    {
      id: 'nats',
      index: '01',
      label: 'NATS',
      cue: 'MoE · BoAT portal',
      detail: 'National Apprenticeship Training Scheme for degree and diploma graduates.',
      summary: 'Ministry of Education portal connecting graduates and diploma holders with PSU and industry hosts.',
      distinction:
        'NATS is governed by the Ministry of Education through regional Boards of Apprenticeship Training (BoAT) and serves engineering/general graduates and diploma holders, distinct from NAPS.',
      basis: 'MoE / BoAT governance',
      employmentStatus: 'Supervised training · Not permanent employment',
      referencedDegrees: ['B.Tech / B.E.', 'B.Sc.', 'BCA'],
      portalUrl: 'https://nats.education.gov.in/',
      portalLabel: 'Open NATS 2.0 portal',
      steps: ['Register on NATS 2.0', 'Verify institute record', 'Apply to host seats', 'Sign training contract'],
      stepDetails: [
        { label: 'Register on NATS 2.0', detail: 'Create a student profile with graduation year and qualification.' },
        { label: 'Verify institute record', detail: 'Wait for enrollment ID approval against college/board data.' },
        { label: 'Apply to host seats', detail: 'Browse PSU, government lab, and private establishment notices.' },
        { label: 'Sign training contract', detail: 'Confirm duration, stipend split, and location before joining.' },
      ],
    },
    {
      id: 'naps',
      index: '02',
      label: 'NAPS',
      cue: 'MSDE · Trade & ops',
      detail: 'National Apprenticeship Promotion Scheme across designated and optional trades.',
      summary: 'MSDE industry apprenticeship portal spanning manufacturing, IT operations, and service trades.',
      distinction:
        'NAPS operates on Apprenticeship India under MSDE, covering designated trades and employer-designed optional trades with structured on-the-job training contracts.',
      basis: 'MSDE / Apprenticeship India',
      employmentStatus: 'Apprenticeship contract · Employer-defined terms',
      portalUrl: 'https://www.apprenticeshipindia.gov.in/',
      portalLabel: 'Open Apprenticeship India',
      steps: ['Create candidate profile', 'Complete eKYC & bank', 'Filter trade notices', 'Accept contract'],
      stepDetails: [
        { label: 'Create candidate profile', detail: 'Register on Apprenticeship India with education and trade details.' },
        { label: 'Complete eKYC & bank', detail: 'Verify Aadhaar eKYC and DBT-enabled bank details for stipend flow.' },
        { label: 'Filter trade notices', detail: 'Inspect designated vs. optional trade scope and host location.' },
        { label: 'Accept contract', detail: 'Review stipend, working hours, and training syllabus on the portal.' },
      ],
    },
    {
      id: 'graduate',
      index: '03',
      label: 'Graduate apprenticeships',
      cue: 'Degree route',
      detail: 'Structured 1-year workplace training for engineering and general degree graduates.',
      summary: 'Degree-level apprenticeships at PSUs, R&D labs, and enterprise engineering teams.',
      distinction:
        'Graduate apprenticeships require a completed bachelor’s degree in an accepted discipline (often within a specific graduation-year window) and provide supervised training rather than direct permanent hiring.',
      basis: 'Bachelor’s degree notice',
      employmentStatus: 'Degree-level training · Confirm graduation window',
      referencedDegrees: ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA'],
      portalUrl: 'https://nats.education.gov.in/',
      portalLabel: 'Explore graduate routes on NATS',
      steps: ['Verify degree & batch', 'Enroll on official portal', 'Submit host application', 'Complete verification'],
      stepDetails: [
        { label: 'Verify degree & batch', detail: 'Check accepted branches and maximum years since graduation.' },
        { label: 'Enroll on official portal', detail: 'Keep your NATS enrollment number active before host deadlines.' },
        { label: 'Submit host application', detail: 'Apply via both the portal and any separate PSU/employer form.' },
        { label: 'Complete verification', detail: 'Present provisional degree, mark sheets, and medical fitness if asked.' },
      ],
    },
    {
      id: 'technician',
      index: '04',
      label: 'Technician apprenticeships',
      cue: 'Diploma & trade',
      detail: 'Applied technical and shop-floor apprenticeships for diploma, vocational, and ITI holders.',
      summary: 'Hands-on equipment, systems maintenance, and industrial operations training routes.',
      distinction:
        'Technician and trade apprenticeships target polytechnic diploma, vocational, and ITI qualifications; always check whether a host advertises under NATS (diploma) or NAPS (trade).',
      basis: 'Diploma / ITI / vocational',
      employmentStatus: 'Technical training · Distinct from graduate route',
      portalUrl: 'https://www.apprenticeshipindia.gov.in/',
      portalLabel: 'Explore technical routes on NAPS',
      steps: ['Confirm diploma/trade', 'Pick NATS or NAPS', 'Check location & shifts', 'Sign & onboard'],
      stepDetails: [
        { label: 'Confirm diploma/trade', detail: 'Verify if the notice seeks an engineering diploma, ITI, or vocational trade.' },
        { label: 'Pick NATS or NAPS', detail: 'Register on NATS for diploma technician seats or NAPS for trade seats.' },
        { label: 'Check location & shifts', detail: 'Review plant/lab site rules, safety gear, and monthly stipend.' },
        { label: 'Sign & onboard', detail: 'Finalize the digital apprenticeship contract before reporting.' },
      ],
    },
  ],
};

export function matchesExperienceTrack(
  record: OpportunityRecord,
  hub: CareerHubId,
  track: string
): boolean {
  if (track === 'all') return true;
  if (!EXPERIENCE_TRACKS[hub]?.some((t) => t.id === track)) return false;
  const text = [
    record.title,
    record.organization,
    record.classification,
    record.summary,
    record.selectionProcess,
  ].join(' ');
  if (hub === 'scholarships') {
    if (track === 'national') return /\b(national scholarship|central sector|central government)\b/i.test(text);
    if (track === 'state') return /\b(state scholarship|state government)\b/i.test(text);
    if (track === 'merit') return /\bmerit\b/i.test(text);
    return /\b(income.based|need.based|means.tested|income criteria|merit.cum.means)\b/i.test(text);
  }
  if (hub === 'apprenticeships') {
    if (track === 'nats') return /\b(nats|national apprenticeship training scheme)\b/i.test(text);
    if (track === 'naps') return /\b(naps|national apprenticeship promotion scheme)\b/i.test(text);
    if (track === 'graduate') return /\b(graduate apprentice|degree apprentice)/i.test(text);
    return /\b(technician apprentice|diploma apprentice|trade apprentice|vocational apprentice)/i.test(text);
  }
  if (hub === 'developer-programs') {
    if (track === 'arcade') return /\b(google cloud arcade|cloud arcade|the arcade)\b/i.test(text);
    if (track === 'community')
      return /\b(gdg|developer community|developer groups|developer club)\b/i.test(text);
    if (track === 'ambassador') return /\bambassador\b/i.test(text);
    return /\b(learning challenge|skill challenge|training challenge)\b/i.test(text);
  }
  if (hub === 'virtual-experience') {
    const isSimulation = isVirtualSimulationRecord(record);
    if (track === 'simulation') return isSimulation;
    if (track === 'virtual-internship') return /\bvirtual internship\b/i.test(text) && !isSimulation;
    if (track === 'industry') return /\b(training|industry learning|netacad)\b/i.test(text) && !isSimulation;
    return /\b(project|portfolio)\b/i.test(text) && !isSimulation;
  }
  if (hub === 'research-fellowships') {
    if (track === 'research-internship')
      return /\binternship\b/i.test(record.title + ' ' + record.classification);
    if (track === 'academic') return /\b(academic|research program|research programme)\b/i.test(text);
    if (track === 'fellowship')
      return record.category === 'Fellowships' || /\bfellowship\b/i.test(record.title);
    return hasDocumentedMonetaryFunding(record);
  }
  if (hub === 'open-source') {
    if (track === 'gsoc') return /\b(gsoc|google summer of code)\b/i.test(text);
    if (track === 'outreachy') return /\boutreachy\b/i.test(text);
    if (track === 'lfx') return /\b(lfx|linux foundation mentorship)\b/i.test(text);
    return /\b(contribution|contributor|first issue)\b/i.test(text);
  }
  if (hub === 'internships') {
    if (track === 'remote') return record.workMode === 'Remote';
    if (track === 'summer') return /\bsummer\b/i.test(text);
    if (track === 'winter') return /\bwinter\b/i.test(text);
    if (track === 'aicte') return /\baicte\b/i.test(text);
    if (track === 'government') return /\b(government|isro|drdo|barc|ministry)\b/i.test(text);
    return /\b(corporate|company internship|industry internship)\b/i.test(text);
  }
  if (track === 'ppo') return record.ppoAvailable === true;
  if (track === 'prize') {
    const amount = record.compensation?.trim() || '';
    return (
      record.compensationType === 'Prize Pool' &&
      amount.length > 0 &&
      !/^(unknown|not specified|n\/a|tba|tbd|none|unpaid)$/i.test(amount) &&
      !/unknown|not specified/i.test(amount)
    );
  }
  if (track === 'hiring') return /\b(hiring challenge|recruitment challenge|job offer)\b/i.test(text);
  return /\b(internship opportunity|internship offer|internship selection)\b/i.test(text);
}

export function classifyExperienceTrack(
  record: OpportunityRecord,
  hub: CareerHubId
): ExperienceTrack | undefined {
  const tracks = EXPERIENCE_TRACKS[hub];
  if (!tracks) return undefined;
  return tracks.find((t) => matchesExperienceTrack(record, hub, t.id));
}

