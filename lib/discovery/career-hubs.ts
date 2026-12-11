import type { OpportunityRecord } from '@/lib/opportunities-data';
import { getIstCalendarDateKey } from '@/lib/opportunities-data';
import { hasRecordedVerificationEvidence, isLivePublicRecord } from '@/lib/catalogue/records';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';

export type CareerHubId = 'freshers' | 'exam-to-career' | 'government-tech';
export type CareerGuide = { title: string; subtitle: string; url: string; tag: string };
export const CAREER_HUBS: Record<CareerHubId, { title: string; accent: string; intro: string; category: string; guides: CareerGuide[] }> = {
  freshers: {
    title: 'Fresher careers', accent: 'Your first chapter.', intro: 'Find a starting point, not just a job title.', category: 'Jobs',
    guides: [
      { title: 'TCS graduate hiring', subtitle: 'Company recruitment drives and graduate roles.', url: 'https://www.tcs.com/careers/india', tag: 'Graduate hiring' },
      { title: 'National Career Service', subtitle: 'Explore employer listings and career services.', url: 'https://www.ncs.gov.in/', tag: 'Job directory' },
      { title: 'Graduate apprenticeships', subtitle: 'Industry training through NATS.', url: 'https://nats.education.gov.in/', tag: 'Apprenticeships' },
    ],
  },
  'exam-to-career': {
    title: 'Exam to career', accent: 'Make your score count.', intro: 'Explore assessment-based recruitment routes.', category: 'Exam-based recruitment',
    guides: [
      { title: 'TCS iON NQT', subtitle: 'Apply to employers accepting your score; each role has its own criteria.', url: 'https://www.tcsion.com/hub/national-qualifier-test/', tag: 'Score-based hiring' },
      { title: 'TCS company hiring', subtitle: 'Separate recruitment drives; check the official notice.', url: 'https://www.tcs.com/careers/india', tag: 'Company assessment' },
      { title: 'DRDO Scientist B', subtitle: 'Check discipline-specific GATE and recruitment requirements.', url: 'https://rac.gov.in/', tag: 'GATE pathway' },
      { title: 'BARC OCES / DGFS', subtitle: 'Scientific officer training and selection routes.', url: 'https://barc.gov.in/careers/recruitment.html', tag: 'Scientific careers' },
    ],
  },
  'government-tech': {
    title: 'Government tech careers', accent: 'Build for the nation.', intro: 'Discover technical careers beyond private-sector placements.', category: 'Government',
    guides: [
      { title: 'ISRO', subtitle: 'Scientist, engineer and technical recruitment notices.', url: 'https://www.isro.gov.in/Careers.html', tag: 'Space & engineering' },
      { title: 'DRDO / RAC', subtitle: 'Scientist recruitment and discipline-specific selection.', url: 'https://rac.gov.in/', tag: 'Research & engineering' },
      { title: 'BARC', subtitle: 'Scientific officer training and technical recruitment.', url: 'https://barc.gov.in/careers/recruitment.html', tag: 'Science & technology' },
      { title: 'IBPS specialist officers', subtitle: 'Bank IT roles when announced; check qualifications.', url: 'https://www.ibps.in/', tag: 'Banking technology' },
      { title: 'POWERGRID', subtitle: 'Check technical and graduate recruitment notices.', url: 'https://www.powergrid.in/', tag: 'Public sector' },
    ],
  },
};

export const HUB_DEGREES = ['B.Tech / B.E.', 'BCA', 'B.Sc.', 'MCA', 'M.Sc.', 'M.Tech / M.E.'] as const;
export type HubDegree = typeof HUB_DEGREES[number];
export function matchesHubDegree(record: OpportunityRecord, degree: HubDegree): boolean {
  const aliases = degree.split(' / ').map(x => x.toLowerCase().replace(/[^a-z]/g, ''));
  return (record.eligibleDegrees || []).some(value => {
    const compact = value.toLowerCase().replace(/[^a-z]/g, '');
    return aliases.some(alias => compact === alias || (alias.length >= 3 && compact.startsWith(alias)));
  });
}
export function matchesCareerHub(record: OpportunityRecord, hub: CareerHubId): boolean {
  if (hub === 'freshers') return record.category === 'Jobs' &&
    (record.eligibleStages || []).some(stage => stage === 'Final Year' || stage === 'Recent Graduate' || stage === 'Early Career (0-3 Yrs)') &&
    (record.minExperienceMonths ?? 0) === 0;
  if (hub === 'exam-to-career') return ['Jobs','Government','Exam-based recruitment'].includes(record.category) &&
    !!record.requiredExam?.trim() && !/^(none|unknown|not specified|n\/a)$/i.test(record.requiredExam.trim());
  return record.category === 'Government' && /\b(technolog(?:y|ical)|technical|engineer(?:ing)?|scientist|software|computer|\bIT\b|cyber|electronics|data science|informatics)\b/i.test(record.title + ' ' + record.classification);
}
export function selectCareerHubOpenings(records: OpportunityRecord[], hub: CareerHubId, now = new Date()): OpportunityRecord[] {
  return records.filter(record => {
    if (!isLivePublicRecord(record) || !hasRecordedVerificationEvidence(record) || !matchesCareerHub(record, hub)) return false;
    const deadline = evaluateCanonicalDeadlineIntelligence({ opportunity: record, referenceDateKey: getIstCalendarDateKey(now), referenceNowIso: now.toISOString() });
    return deadline.isApplicationsOpen && !deadline.hasUncertainty;
  }).sort((a,b) => (Date.parse(a.deadline) || Number.MAX_SAFE_INTEGER) - (Date.parse(b.deadline) || Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title));
}
