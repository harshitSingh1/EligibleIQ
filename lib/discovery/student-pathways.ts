import { CAREER_HUBS, matchesCareerHub, type CareerHubId } from './career-hubs';
import {
  evaluateEligibility,
  getIstCalendarDateKey,
  type OpportunityRecord,
  type StudentProfile,
} from '@/lib/opportunities-data';
import {
  hasRecordedVerificationEvidence,
  isLivePublicRecord,
} from '@/lib/catalogue/records';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';

export type PathwayGroupId = 'work' | 'build' | 'learn';

export interface PathwayGroupDefinition {
  id: PathwayGroupId;
  label: string;
  tagline: string;
  accent: 'indigo' | 'amber' | 'cobalt';
  hubs: readonly CareerHubId[];
}

export const PATHWAY_GROUPS: readonly PathwayGroupDefinition[] = [
  {
    id: 'work',
    label: 'Start a career',
    tagline: 'Entry hiring, exam tracks, public labs, and structured training',
    accent: 'indigo',
    hubs: ['freshers', 'exam-to-career', 'government-tech', 'apprenticeships'],
  },
  {
    id: 'build',
    label: 'Build experience',
    tagline: 'Open source, seasonal internships, hackathons, and simulations',
    accent: 'amber',
    hubs: ['open-source', 'internships', 'hackathons', 'virtual-experience'],
  },
  {
    id: 'learn',
    label: 'Learn and research',
    tagline: 'Developer communities, academic labs, fellowships, and funding',
    accent: 'cobalt',
    hubs: ['developer-programs', 'research-fellowships', 'scholarships'],
  },
] as const;

export const PATHWAY_DEGREES = [
  'B.Tech / B.E.',
  'BCA',
  'B.Sc.',
  'MCA',
  'M.Sc.',
  'M.Tech / M.E.',
  'Other',
] as const;

export interface PathwayNodeOption {
  id: CareerHubId;
  groupId: PathwayGroupId;
  groupLabel: string;
  title: string;
  intro: string;
  count: number;
}

export function pathwayOptions(
  group: string,
  records: OpportunityRecord[],
  degree: string,
  now = new Date()
): PathwayNodeOption[] {
  const live = verifiedExplorerRecords(records, now);
  const normalizedDegree = degree.toLowerCase().trim();

  return PATHWAY_GROUPS.filter((g) => group === 'all' || g.id === group).flatMap((g) =>
    g.hubs.map((id) => ({
      id,
      groupId: g.id,
      groupLabel: g.label,
      title: CAREER_HUBS[id].title,
      intro: CAREER_HUBS[id].intro,
      count: live.filter(
        (o) =>
          matchesCareerHub(o, id) &&
          (!normalizedDegree ||
            (o.eligibleDegrees || []).some(
              (d) => d.toLowerCase().trim() === normalizedDegree
            ))
      ).length,
    }))
  );
}

export function verifiedExplorerRecords(
  records: OpportunityRecord[],
  now = new Date()
): OpportunityRecord[] {
  return records.filter((o) => {
    if (!isLivePublicRecord(o) || !hasRecordedVerificationEvidence(o)) return false;
    const d = evaluateCanonicalDeadlineIntelligence({
      opportunity: o,
      referenceDateKey: getIstCalendarDateKey(now),
      referenceNowIso: now.toISOString(),
    });
    return d.isApplicationsOpen && !d.hasUncertainty;
  });
}

// Explicit exam names only. Do not equate general iON scores with company recruitment.
export function examNameKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function examMatches(
  record: OpportunityRecord,
  exams: readonly string[]
): boolean {
  const required = examNameKey(record.requiredExam || '');
  return (
    !!required &&
    !['none', 'unknown', 'n/a', 'not specified'].includes(required) &&
    exams.some((e) => examNameKey(e) === required)
  );
}

/**
 * Matches verified opportunities either by explicit `requiredExam` or by an
 * admin-verified explicit exam-to-opportunity mapping. Never equates TCS iON NQT
 * with direct TCS recruitment and never implies guaranteed selection.
 */
export function examMatchesWithDefinitions(
  record: OpportunityRecord,
  exams: readonly string[],
  examDefinitions?: ReadonlyArray<{
    officialName: string;
    aliases?: readonly string[];
    explicitMappings?: ReadonlyArray<{ opportunityIds: readonly string[] }>;
  }>
): boolean {
  if (examMatches(record, exams)) return true;
  if (!examDefinitions || examDefinitions.length === 0 || exams.length === 0) {
    return false;
  }

  const studentKeys = new Set(exams.map((e) => examNameKey(e)).filter(Boolean));
  for (const def of examDefinitions) {
    const defKeys = [
      examNameKey(def.officialName),
      ...(def.aliases || []).map((a) => examNameKey(a)),
    ].filter(Boolean);
    const holdsExam = defKeys.some((k) => studentKeys.has(k));
    if (!holdsExam) continue;

    for (const mapping of def.explicitMappings || []) {
      if (mapping.opportunityIds.includes(record.id)) {
        return true;
      }
    }
  }
  return false;
}

export function explorerResults(
  records: OpportunityRecord[],
  profile: StudentProfile,
  now = new Date()
) {
  return verifiedExplorerRecords(records, now).map((opportunity) => ({
    opportunity,
    assessment: evaluateEligibility(opportunity, profile),
  }));
}
