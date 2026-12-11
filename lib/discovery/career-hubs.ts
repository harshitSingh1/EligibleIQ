import type { OpportunityRecord } from '@/lib/opportunities-data';
import { getIstCalendarDateKey } from '@/lib/opportunities-data';
import { hasRecordedVerificationEvidence, isLivePublicRecord } from '@/lib/catalogue/records';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';

export type CareerHubId = 'freshers' | 'exam-to-career' | 'government-tech' | 'open-source' | 'internships' | 'hackathons' | 'developer-programs' | 'virtual-experience' | 'research-fellowships';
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
      'Start from the outcome you want—direct hiring, Pre-Placement Offers, internships, or verified prize pools.',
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
  'developer-programs': {"code":"D02.07","title":"Developer programs","lead":"Level up","accent":"together.","intro":"Find learning challenges, campus communities and ambassador programs.","category":"Student programs","guides":[{"title":"Google Cloud Arcade","subtitle":"Hands-on cloud challenges; rewards depend on announced rules.","url":"https://www.cloudskillsboost.google/","tag":"Cloud learning"},{"title":"Developer communities","subtitle":"Find campus and local developer groups.","url":"https://developers.google.com/community/gdg","tag":"Community"},{"title":"Ambassador programs","subtitle":"Explore student leadership programs and their eligibility.","url":"https://studentambassadors.microsoft.com/","tag":"Leadership"},{"title":"Learning challenges","subtitle":"Explore structured learning activities, not guaranteed jobs.","url":"https://learn.microsoft.com/training/","tag":"Skills"}]},
  'virtual-experience': {"code":"D02.08","title":"Virtual experience","lead":"Try the work","accent":"first.","intro":"Discover simulations, virtual training and practical projects without confusing them with employment.","category":"Virtual experiences","guides":[{"title":"Job simulations","subtitle":"Self-paced sample work, not employment or a real internship.","url":"https://www.theforage.com/","tag":"Practice"},{"title":"Virtual internships","subtitle":"Check the provider, supervision and actual internship terms.","url":"https://internship.aicte-india.org/","tag":"Structured learning"},{"title":"Industry learning","subtitle":"Explore industry learning resources and guided projects.","url":"https://www.netacad.com/","tag":"Practical skills"},{"title":"Project practice","subtitle":"Use guided projects to demonstrate skills.","url":"https://www.skillsbuild.org/","tag":"Portfolio"}]},
  'research-fellowships': {"code":"D02.09","title":"Research & fellowships","lead":"Ask better","accent":"questions.","intro":"Explore research placements, academic programs and fellowships with documented funding.","category":"Research","guides":[{"title":"Research internships","subtitle":"Check institutional eligibility and supervisor requirements.","url":"https://www.ias.ac.in/","tag":"Lab experience"},{"title":"Academic programs","subtitle":"Explore structured academic research programs.","url":"https://www.iisc.ac.in/","tag":"Research training"},{"title":"Fellowships","subtitle":"Fellowships vary by degree, discipline and award terms.","url":"https://www.anrf.gov.in/","tag":"Research support"},{"title":"Funded research","subtitle":"Only listings with documented grant or stipend information.","url":"https://www.csir.res.in/","tag":"Explicit funding"}]},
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
  if (hub === 'developer-programs') return record.category === 'Student programs' && /\b(developer|ambassador|arcade|cloud|learning challenge|coding community)\b/i.test(record.title + ' ' + record.classification + ' ' + record.summary);
  if (hub === 'virtual-experience') return record.category === 'Virtual experiences';
  if (hub === 'research-fellowships') return record.category === 'Research' || record.category === 'Fellowships';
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
        'Confirm minimum tenure—some winter listings span 4–8 weeks while 6-month tracks target final-semester students.',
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
        'Selection depends on online assessments, technical interviews, and verified role eligibility—never inferred.',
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
        'Shown strictly when verified catalogue records explicitly record Pre-Placement Offer availability—never assumed.',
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
  'developer-programs': [{"id":"arcade","index":"01","label":"Google Cloud Arcade","cue":"Cloud learning","detail":"Hands-on cloud challenges; rewards depend on announced rules.","summary":"Hands-on cloud challenges; rewards depend on announced rules.","distinction":"Hands-on cloud challenges; rewards depend on announced rules.","basis":"Cloud learning","portalUrl":"https://www.cloudskillsboost.google/","portalLabel":"Official resource","steps":["Choose a learning path","Complete labs","Check challenge rules","Track progress"],"stepDetails":[{"label":"Choose a learning path","detail":""},{"label":"Complete labs","detail":""},{"label":"Check challenge rules","detail":""},{"label":"Track progress","detail":""}]},{"id":"community","index":"02","label":"Developer communities","cue":"Community","detail":"Find campus and local developer groups.","summary":"Find campus and local developer groups.","distinction":"Find campus and local developer groups.","basis":"Community","portalUrl":"https://developers.google.com/community/gdg","portalLabel":"Official resource","steps":["Find a group","Attend events","Build together","Share learning"],"stepDetails":[{"label":"Find a group","detail":""},{"label":"Attend events","detail":""},{"label":"Build together","detail":""},{"label":"Share learning","detail":""}]},{"id":"ambassador","index":"03","label":"Ambassador programs","cue":"Leadership","detail":"Explore student leadership programs and their eligibility.","summary":"Explore student leadership programs and their eligibility.","distinction":"Explore student leadership programs and their eligibility.","basis":"Leadership","portalUrl":"https://studentambassadors.microsoft.com/","portalLabel":"Official resource","steps":["Read requirements","Build a portfolio","Apply if open","Participate"],"stepDetails":[{"label":"Read requirements","detail":""},{"label":"Build a portfolio","detail":""},{"label":"Apply if open","detail":""},{"label":"Participate","detail":""}]},{"id":"learning","index":"04","label":"Learning challenges","cue":"Skills","detail":"Explore structured learning activities, not guaranteed jobs.","summary":"Explore structured learning activities, not guaranteed jobs.","distinction":"Explore structured learning activities, not guaranteed jobs.","basis":"Skills","portalUrl":"https://learn.microsoft.com/training/","portalLabel":"Official resource","steps":["Choose a skill","Practice","Complete modules","Review progress"],"stepDetails":[{"label":"Choose a skill","detail":""},{"label":"Practice","detail":""},{"label":"Complete modules","detail":""},{"label":"Review progress","detail":""}]}],
  'virtual-experience': [{"id":"simulation","index":"01","label":"Job simulations","cue":"Practice","detail":"Self-paced sample work, not employment or a real internship.","summary":"Self-paced sample work, not employment or a real internship.","distinction":"Self-paced sample work, not employment or a real internship.","basis":"Practice","portalUrl":"https://www.theforage.com/","portalLabel":"Official resource","steps":["Choose a role","Review brief","Complete tasks","Reflect on skills"],"stepDetails":[{"label":"Choose a role","detail":""},{"label":"Review brief","detail":""},{"label":"Complete tasks","detail":""},{"label":"Reflect on skills","detail":""}]},{"id":"virtual-internship","index":"02","label":"Virtual internships","cue":"Structured learning","detail":"Check the provider, supervision and actual internship terms.","summary":"Check the provider, supervision and actual internship terms.","distinction":"Check the provider, supervision and actual internship terms.","basis":"Structured learning","portalUrl":"https://internship.aicte-india.org/","portalLabel":"Official resource","steps":["Inspect provider","Check eligibility","Apply if open","Complete tasks"],"stepDetails":[{"label":"Inspect provider","detail":""},{"label":"Check eligibility","detail":""},{"label":"Apply if open","detail":""},{"label":"Complete tasks","detail":""}]},{"id":"industry","index":"03","label":"Industry learning","cue":"Practical skills","detail":"Explore industry learning resources and guided projects.","summary":"Explore industry learning resources and guided projects.","distinction":"Explore industry learning resources and guided projects.","basis":"Practical skills","portalUrl":"https://www.netacad.com/","portalLabel":"Official resource","steps":["Choose topic","Practice labs","Build a project","Review progress"],"stepDetails":[{"label":"Choose topic","detail":""},{"label":"Practice labs","detail":""},{"label":"Build a project","detail":""},{"label":"Review progress","detail":""}]},{"id":"project","index":"04","label":"Project practice","cue":"Portfolio","detail":"Use guided projects to demonstrate skills.","summary":"Use guided projects to demonstrate skills.","distinction":"Use guided projects to demonstrate skills.","basis":"Portfolio","portalUrl":"https://www.skillsbuild.org/","portalLabel":"Official resource","steps":["Choose project","Plan work","Build","Document"],"stepDetails":[{"label":"Choose project","detail":""},{"label":"Plan work","detail":""},{"label":"Build","detail":""},{"label":"Document","detail":""}]}],
  'research-fellowships': [{"id":"research-internship","index":"01","label":"Research internships","cue":"Lab experience","detail":"Check institutional eligibility and supervisor requirements.","summary":"Check institutional eligibility and supervisor requirements.","distinction":"Check institutional eligibility and supervisor requirements.","basis":"Lab experience","portalUrl":"https://www.ias.ac.in/","portalLabel":"Official resource","steps":["Find lab","Review notice","Prepare materials","Apply"],"stepDetails":[{"label":"Find lab","detail":""},{"label":"Review notice","detail":""},{"label":"Prepare materials","detail":""},{"label":"Apply","detail":""}]},{"id":"academic","index":"02","label":"Academic programs","cue":"Research training","detail":"Explore structured academic research programs.","summary":"Explore structured academic research programs.","distinction":"Explore structured academic research programs.","basis":"Research training","portalUrl":"https://www.iisc.ac.in/","portalLabel":"Official resource","steps":["Explore themes","Check qualifications","Prepare statement","Apply"],"stepDetails":[{"label":"Explore themes","detail":""},{"label":"Check qualifications","detail":""},{"label":"Prepare statement","detail":""},{"label":"Apply","detail":""}]},{"id":"fellowship","index":"03","label":"Fellowships","cue":"Research support","detail":"Fellowships vary by degree, discipline and award terms.","summary":"Fellowships vary by degree, discipline and award terms.","distinction":"Fellowships vary by degree, discipline and award terms.","basis":"Research support","portalUrl":"https://www.anrf.gov.in/","portalLabel":"Official resource","steps":["Find scheme","Review eligibility","Prepare proposal","Apply"],"stepDetails":[{"label":"Find scheme","detail":""},{"label":"Review eligibility","detail":""},{"label":"Prepare proposal","detail":""},{"label":"Apply","detail":""}]},{"id":"funded","index":"04","label":"Funded research","cue":"Explicit funding","detail":"Only listings with documented grant or stipend information.","summary":"Only listings with documented grant or stipend information.","distinction":"Only listings with documented grant or stipend information.","basis":"Explicit funding","portalUrl":"https://www.csir.res.in/","portalLabel":"Official resource","steps":["Check funding","Review terms","Prepare documents","Apply"],"stepDetails":[{"label":"Check funding","detail":""},{"label":"Review terms","detail":""},{"label":"Prepare documents","detail":""},{"label":"Apply","detail":""}]}],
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
  if (hub === 'developer-programs') {
    if(track==='arcade') return /\b(google cloud arcade|cloud arcade|the arcade)\b/i.test(text);
    if(track==='community') return /\b(gdg|developer community|developer groups|developer club)\b/i.test(text);
    if(track==='ambassador') return /\bambassador\b/i.test(text);
    return /\b(learning challenge|skill challenge|training challenge)\b/i.test(text);
  }
  if (hub === 'virtual-experience') {
    if(track==='simulation') return /\b(simulation|forage)\b/i.test(text);
    if(track==='virtual-internship') return /\bvirtual internship\b/i.test(text) && !/\b(simulation|forage)\b/i.test(text);
    if(track==='industry') return /\b(training|industry learning|netacad)\b/i.test(text);
    return /\b(project|portfolio)\b/i.test(text);
  }
  if (hub === 'research-fellowships') {
    if(track==='research-internship') return /\binternship\b/i.test(record.title+' '+record.classification);
    if(track==='academic') return /\b(academic|research program|research programme)\b/i.test(text);
    if(track==='fellowship') return record.category==='Fellowships' || /\bfellowship\b/i.test(record.title);
    return ['Stipend','Grant / Scholarship'].includes(record.compensationType) && /\d/.test(record.compensation || '') && !/unknown|not specified|unpaid|tbd|tba/i.test(record.compensation || '');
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

