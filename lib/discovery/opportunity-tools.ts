import { type OpportunityRecord, getIstCalendarDateKey } from '@/lib/opportunities-data';
import { isLivePublicRecord, hasRecordedVerificationEvidence } from '@/lib/catalogue/records';
import { evaluateCanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';
import { parseLocalCalendarDate } from '@/lib/tracker/tracker-calendar-engine';
import { verifiedExplorerRecords } from './student-pathways';
import { matchesCareerHub } from './career-hubs';

export type PublicCalendarEvent = {
  id: string;
  opportunityId: string;
  slug: string;
  title: string;
  organization: string;
  date: string;
  kind: 'opening' | 'deadline' | 'assessment';
  source: string;
};

export function publicCalendarEvents(
  records: OpportunityRecord[],
  now = new Date()
): PublicCalendarEvent[] {
  const today = getIstCalendarDateKey(now);
  return records
    .flatMap((o) => {
      if (
        !isLivePublicRecord(o) ||
        !hasRecordedVerificationEvidence(o) ||
        o.verificationStatus !== 'officially_verified' ||
        o.sourceType !== 'Official source'
      ) {
        return [];
      }
      const d = evaluateCanonicalDeadlineIntelligence({
        opportunity: o,
        referenceDateKey: today,
        referenceNowIso: now.toISOString(),
      });
      if (d.hasUncertainty || !['Officially announced', 'Extended'].includes(o.deadlineType)) {
        return [];
      }
      const events: PublicCalendarEvent[] = [];
      const add = (kind: PublicCalendarEvent['kind'], date: string | null | undefined) => {
        if (!date || !parseLocalCalendarDate(date) || date < today) return;
        events.push({
          id: `${o.id}:${kind}`,
          opportunityId: o.id,
          slug: o.slug || o.id,
          title: o.title,
          organization: o.organization,
          date,
          kind,
          source: o.officialUrl,
        });
      };
      if (d.isNotYetOpen) add('opening', d.openingDateKey);
      if (d.isApplicationsOpen || d.isNotYetOpen) add('deadline', d.normalizedDateKey);
      // Assessment date must be explicitly recorded in the public catalogue, not inferred from requiredExam.
      add('assessment', o.assessmentDate);
      return events;
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export function formatIstCalendarLabel(dateKey: string): string {
  const parsed = parseLocalCalendarDate(dateKey);
  if (!parsed) return dateKey;
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)));
}

export function formatMonthHeading(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Intl.DateTimeFormat('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function groupEventsByDate(
  events: PublicCalendarEvent[]
): Array<{ date: string; label: string; events: PublicCalendarEvent[] }> {
  const groups = new Map<string, PublicCalendarEvent[]>();
  for (const event of events) {
    const existing = groups.get(event.date);
    if (existing) existing.push(event);
    else groups.set(event.date, [event]);
  }
  return Array.from(groups.entries()).map(([date, list]) => ({
    date,
    label: formatIstCalendarLabel(date),
    events: list,
  }));
}

export function findSuggestedMonth(
  events: PublicCalendarEvent[],
  currentMonth: string
): string | null {
  if (!events.length) return null;
  const futureOrLater = events.find((e) => e.date.slice(0, 7) >= currentMonth);
  return (futureOrLater || events[0]).date.slice(0, 7);
}

export type CollectionArtworkKind =
  | 'launchpad'
  | 'gov-tech'
  | 'fresher'
  | 'open-source'
  | 'funding'
  | 'research';

export interface DiscoveryCollectionDefinition {
  id: 'first-year' | 'gov-it' | 'freshers' | 'open-source' | 'funding' | 'research';
  title: string;
  subtitle: string;
  category: string;
  audience: string;
  tone: 'rose' | 'blue' | 'violet' | 'amber';
  artwork: CollectionArtworkKind;
  pathwayHref: string;
  predicate: (o: OpportunityRecord) => boolean;
}

export const DISCOVERY_COLLECTIONS: readonly DiscoveryCollectionDefinition[] = [
  {
    id: 'first-year',
    title: 'First-year launchpad',
    subtitle: 'Explicitly welcomes first-year students',
    category: 'Stage & Access',
    audience: 'First-year & 2029/2030 cohorts',
    tone: 'rose',
    artwork: 'launchpad',
    pathwayHref: '/careers/developer-programs',
    predicate: (o: OpportunityRecord) =>
      o.eligibleStages.includes('First Year') || o.firstYearFriendly === true,
  },
  {
    id: 'gov-it',
    title: 'Government IT careers',
    subtitle: 'Public technology and computing roles',
    category: 'Public & Tech',
    audience: 'CS, IT & engineering graduates',
    tone: 'blue',
    artwork: 'gov-tech',
    pathwayHref: '/careers/government-tech',
    predicate: (o: OpportunityRecord) =>
      matchesCareerHub(o, 'government-tech') &&
      /\b(IT|software|computer|cyber|informatics|data science)\b/i.test(
        `${o.title} ${o.classification}`
      ),
  },
  {
    id: 'freshers',
    title: 'Start from zero',
    subtitle: 'Fresher recruitment pathways',
    category: 'Early Career',
    audience: '0–12 months experience',
    tone: 'violet',
    artwork: 'fresher',
    pathwayHref: '/careers/freshers',
    predicate: (o: OpportunityRecord) => matchesCareerHub(o, 'freshers'),
  },
  {
    id: 'open-source',
    title: 'Build in the open',
    subtitle: 'Open-source programs',
    category: 'Open Ecosystem',
    audience: 'Student contributors & builders',
    tone: 'blue',
    artwork: 'open-source',
    pathwayHref: '/careers/open-source',
    predicate: (o: OpportunityRecord) => o.category === 'Open source',
  },
  {
    id: 'funding',
    title: 'Fund your education',
    subtitle: 'Scholarship opportunities',
    category: 'Funding & Grants',
    audience: 'Merit & documented-need scholars',
    tone: 'amber',
    artwork: 'funding',
    pathwayHref: '/careers/scholarships',
    predicate: (o: OpportunityRecord) => o.category === 'Scholarships',
  },
  {
    id: 'research',
    title: 'Research your curiosity',
    subtitle: 'Research and fellowship programs',
    category: 'Academic & Lab',
    audience: 'Laboratory interns & fellows',
    tone: 'violet',
    artwork: 'research',
    pathwayHref: '/careers/research-fellowships',
    predicate: (o: OpportunityRecord) => matchesCareerHub(o, 'research-fellowships'),
  },
];

export function collectionRecords(
  records: OpportunityRecord[],
  id: string,
  now = new Date()
) {
  const collection = DISCOVERY_COLLECTIONS.find((c) => c.id === id);
  return collection
    ? verifiedExplorerRecords(records, now).filter(collection.predicate)
    : [];
}

export type ComparisonSectionId = 'eligibility' | 'benefits' | 'process';

export interface ComparisonMatrixRow {
  id: string;
  label: string;
  section: ComparisonSectionId;
  values: string[];
  stagesList?: string[][];
  hasDifference: boolean;
  isAllUnspecified: boolean;
}

function cleanFieldValue(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : 'Not specified';
}

function cleanListValue(value: readonly (string | number)[] | undefined): string {
  return value?.length ? value.join(', ') : 'Not specified';
}

export function parseSelectionStages(selectionProcess?: string): string[] {
  if (!selectionProcess || !selectionProcess.trim()) return [];
  const raw = selectionProcess.trim();
  if (/^not specified$/i.test(raw)) return [];
  const split = raw
    .split(/\s*(?:→|->|»|\n|\||;)\s*/g)
    .map((s) => s.replace(/^\d+[.)]\s*/, '').trim())
    .filter(Boolean);
  if (split.length > 1) return split;
  const commaSplit = raw
    .split(/\s*,\s*/g)
    .map((s) => s.trim())
    .filter(Boolean);
  return commaSplit.length > 1 ? commaSplit : [raw];
}

export function buildComparisonMatrix(records: OpportunityRecord[]): ComparisonMatrixRow[] {
  const rows: Array<{
    id: string;
    label: string;
    section: ComparisonSectionId;
    values: string[];
    stagesList?: string[][];
  }> = [
    {
      id: 'category',
      label: 'Category',
      section: 'eligibility',
      values: records.map((o) => cleanFieldValue(o.category)),
    },
    {
      id: 'degrees',
      label: 'Degrees',
      section: 'eligibility',
      values: records.map((o) => cleanListValue(o.eligibleDegrees)),
    },
    {
      id: 'branches',
      label: 'Eligible branches',
      section: 'eligibility',
      values: records.map((o) => cleanListValue(o.eligibleBranches)),
    },
    {
      id: 'stages',
      label: 'Academic stages',
      section: 'eligibility',
      values: records.map((o) => cleanListValue(o.eligibleStages)),
    },
    {
      id: 'batches',
      label: 'Graduation batches',
      section: 'eligibility',
      values: records.map((o) => cleanListValue(o.eligibleBatches)),
    },
    {
      id: 'min-score',
      label: 'Minimum academic score',
      section: 'eligibility',
      values: records.map((o) =>
        typeof o.minCgpa === 'number' && Number.isFinite(o.minCgpa)
          ? `${o.minCgpa} CGPA`
          : 'Not specified'
      ),
    },
    {
      id: 'skills',
      label: 'Required skills',
      section: 'eligibility',
      values: records.map((o) => cleanListValue(o.requiredSkills)),
    },
    {
      id: 'exam',
      label: 'Required exam',
      section: 'eligibility',
      values: records.map((o) => cleanFieldValue(o.requiredExam)),
    },
    {
      id: 'fee',
      label: 'Application fee',
      section: 'benefits',
      values: records.map((o) => cleanFieldValue(o.applicationFee)),
    },
    {
      id: 'compensation',
      label: 'Compensation / benefits',
      section: 'benefits',
      values: records.map((o) => cleanFieldValue(o.compensation)),
    },
    {
      id: 'work-mode',
      label: 'Work mode',
      section: 'benefits',
      values: records.map((o) => cleanFieldValue(o.workMode)),
    },
    {
      id: 'location',
      label: 'Location',
      section: 'benefits',
      values: records.map((o) => cleanFieldValue(o.location)),
    },
    {
      id: 'deadline',
      label: 'Application deadline',
      section: 'process',
      values: records.map((o) => cleanFieldValue(o.deadline)),
    },
    {
      id: 'selection',
      label: 'Selection process',
      section: 'process',
      values: records.map((o) => cleanFieldValue(o.selectionProcess)),
      stagesList: records.map((o) => parseSelectionStages(o.selectionProcess)),
    },
    {
      id: 'documents',
      label: 'Required documents',
      section: 'process',
      values: records.map((o) => cleanListValue(o.requiredDocuments)),
    },
  ];

  return rows.map((row) => {
    const normalized = row.values.map((v) => v.trim().toLowerCase());
    const unique = new Set(normalized);
    return {
      ...row,
      hasDifference: records.length > 1 && unique.size > 1,
      isAllUnspecified: normalized.every((v) => v === 'not specified'),
    };
  });
}

export function comparisonRows(records: OpportunityRecord[]) {
  return [
    ['Category', ...records.map((o) => cleanFieldValue(o.category))],
    ['Degrees', ...records.map((o) => cleanListValue(o.eligibleDegrees))],
    ['Academic stages', ...records.map((o) => cleanListValue(o.eligibleStages))],
    ['Graduation batches', ...records.map((o) => cleanListValue(o.eligibleBatches))],
    ['Required skills', ...records.map((o) => cleanListValue(o.requiredSkills))],
    ['Required exam', ...records.map((o) => cleanFieldValue(o.requiredExam))],
    ['Application fee', ...records.map((o) => cleanFieldValue(o.applicationFee))],
    ['Compensation / benefits', ...records.map((o) => cleanFieldValue(o.compensation))],
    ['Work mode', ...records.map((o) => cleanFieldValue(o.workMode))],
    ['Application deadline', ...records.map((o) => cleanFieldValue(o.deadline))],
    ['Selection process', ...records.map((o) => cleanFieldValue(o.selectionProcess))],
    ['Required documents', ...records.map((o) => cleanListValue(o.requiredDocuments))],
  ];
}
