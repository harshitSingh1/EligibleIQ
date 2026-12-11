import type { OpportunityRecord } from '@/lib/opportunities-data';
import { getIstCalendarDateKey } from '@/lib/opportunities-data';
import { hasRecordedVerificationEvidence, isLivePublicRecord } from '@/lib/catalogue/records';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';

export type CareerHubId = 'freshers' | 'exam-to-career' | 'government-tech' | 'open-source' | 'internships' | 'hackathons';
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
    code: 'D02.04', title: 'Open source', lead: 'Build in', accent: 'the open.', intro: 'Contribute to real projects, learn with mentors and discover funded programs.', category: 'Open source',
    guides: [
      {title:'Google Summer of Code', subtitle:'Mentored open-source projects; not a Google employment program.', url:'https://summerofcode.withgoogle.com/', tag:'Mentorship'},
      {title:'Outreachy', subtitle:'Open-source internships with program-specific eligibility.', url:'https://www.outreachy.org/', tag:'Internship program'},
      {title:'LFX Mentorship', subtitle:'Linux Foundation project mentorship opportunities.', url:'https://lfx.linuxfoundation.org/tools/mentorship/', tag:'Mentorship'},
      {title:'Good First Issue', subtitle:'Find beginner-friendly issues and read project contribution rules.', url:'https://goodfirstissue.dev/', tag:'Contribution directory'},
    ],
  },
  internships: {
    code:'D02.05', title:'Internship explorer', lead:'Learn by', accent:'doing.', intro:'Explore seasonal, corporate, research and public-sector internships.', category:'Internships',
    guides:[
      {title:'AICTE Internship Portal', subtitle:'Explore student internship listings and program notices.', url:'https://internship.aicte-india.org/', tag:'Internship directory'},
      {title:'NPTEL internships', subtitle:'Check current research and learning internship announcements.', url:'https://nptel.ac.in/internship', tag:'Academic experience'},
      {title:'ISRO internships', subtitle:'Check institutional eligibility and internship guidelines.', url:'https://www.isro.gov.in/InternshipAndProjects.html', tag:'Government'},
      {title:'Microsoft student careers', subtitle:'Explore company internship and early-career programs.', url:'https://careers.microsoft.com/v2/global/en/students', tag:'Corporate'},
    ],
  },
  hackathons:{
    code:'D02.06',title:'Hackathons & competitions',lead:'Make something',accent:'matter.',intro:'Build, compete and discover challenges with documented career benefits.',category:'Hackathons',
    guides:[
      {title:'Smart India Hackathon',subtitle:'National innovation challenges; check each announced edition.',url:'https://www.sih.gov.in/',tag:'Innovation'},
      {title:'Devpost',subtitle:'Discover organizer-hosted hackathons and their official rules.',url:'https://devpost.com/hackathons',tag:'Challenge directory'},
      {title:'Unstop',subtitle:'Explore competitions and hiring challenges; verify organizer terms.',url:'https://unstop.com/',tag:'Challenge directory'},
      {title:'Kaggle competitions',subtitle:'Data science challenges with competition-specific rules and rewards.',url:'https://www.kaggle.com/competitions',tag:'Data science'},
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

export function matchesCareerHub(record: OpportunityRecord, hub: CareerHubId): boolean {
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
  if (hub === 'open-source') return record.category === 'Open source';
  if (hub === 'internships') return record.category === 'Internships' || (record.category === 'Research' && /\binternship\b/i.test(record.title + ' ' + record.classification));
  if (hub === 'hackathons') return record.category === 'Hackathons' || record.category === 'Competitions';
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

export type ExperienceTrack = {id:string; label:string; detail:string; steps:readonly string[]};
export const EXPERIENCE_TRACKS: Partial<Record<CareerHubId, readonly ExperienceTrack[]>> = {
  'open-source': [
    {id:'gsoc',label:'GSoC',detail:'Mentored project contributions',steps:['Explore organizations','Read project ideas','Contribute','Submit proposal']},
    {id:'outreachy',label:'Outreachy',detail:'Open-source internship route',steps:['Check eligibility','Explore projects','Contribute','Apply']},
    {id:'lfx',label:'LFX',detail:'Project mentorship',steps:['Explore projects','Check requirements','Apply','Contribute']},
    {id:'contribution',label:'First contribution',detail:'Learn by participating',steps:['Find an issue','Read guidelines','Discuss approach','Submit change']},
  ],
  internships:[
    {id:'summer',label:'Summer',detail:'Seasonal placements',steps:['Check dates','Review degree rules','Prepare resume','Apply']},
    {id:'winter',label:'Winter',detail:'Short seasonal programs',steps:['Check dates','Review degree rules','Prepare resume','Apply']},
    {id:'corporate',label:'Corporate',detail:'Company-based experience',steps:['Explore teams','Review role','Prepare resume','Apply']},
    {id:'government',label:'Government',detail:'Institutional internships',steps:['Check notice','Confirm eligibility','Gather documents','Apply']},
    {id:'remote',label:'Remote',detail:'Explicit remote work mode',steps:['Check location rules','Review role','Prepare portfolio','Apply']},
    {id:'aicte',label:'AICTE',detail:'Portal-linked programs',steps:['Explore notices','Check provider','Confirm requirements','Apply']},
  ],
  hackathons:[
    {id:'hiring',label:'Hiring challenges',detail:'Explicit recruitment outcome',steps:['Read rules','Register','Compete','Check selection']},
    {id:'ppo',label:'PPO opportunities',detail:'Explicit PPO availability',steps:['Review terms','Register','Compete','Check selection']},
    {id:'internship',label:'Internship opportunities',detail:'Internship-linked challenges',steps:['Read rules','Build','Submit','Check selection']},
    {id:'prize',label:'Prize challenges',detail:'Documented prize pool',steps:['Check rewards','Register','Submit','Check results']},
  ],
};
export function matchesExperienceTrack(record: OpportunityRecord, hub: CareerHubId, track: string): boolean {
  if (track === 'all') return true;
  if (!EXPERIENCE_TRACKS[hub]?.some(t=>t.id===track)) return false;
  const text = [record.title,record.organization,record.classification,record.summary,record.selectionProcess].join(' ');
  if(hub==='open-source'){
    if(track==='gsoc') return /\b(gsoc|google summer of code)\b/i.test(text);
    if(track==='outreachy') return /\boutreachy\b/i.test(text);
    if(track==='lfx') return /\b(lfx|linux foundation mentorship)\b/i.test(text);
    return /\b(contribution|contributor|first issue)\b/i.test(text);
  }
  if(hub==='internships'){
    if(track==='remote') return record.workMode==='Remote';
    if(track==='summer') return /\bsummer\b/i.test(text);
    if(track==='winter') return /\bwinter\b/i.test(text);
    if(track==='aicte') return /\baicte\b/i.test(text);
    if(track==='government') return /\b(government|isro|drdo|barc|ministry)\b/i.test(text);
    return /\b(corporate|company internship|industry internship)\b/i.test(text);
  }
  if(track==='ppo') return record.ppoAvailable===true;
  if(track==='prize') return record.compensationType==='Prize Pool' && !!record.compensation && !/unknown|not specified/i.test(record.compensation);
  if(track==='hiring') return /\b(hiring challenge|recruitment challenge|job offer)\b/i.test(text);
  return /\b(internship opportunity|internship offer|internship selection)\b/i.test(text);
}
