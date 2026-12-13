import {
  CAMPAIGN_RECURRENCE_CADENCES,
  CAMPAIGN_TYPES,
  type CampaignRecurrenceCadence,
  type CampaignStatus,
  type CampaignType,
  type OrganizationCampaignRecord,
  type RecurringProgramCycle,
  filterRecordsByTenant,
} from './organization-engine';

export type CampaignStudioStep = 1 | 2 | 3;

export interface CampaignDraftInput {
  title: string;
  description: string;
  campaignType: CampaignType;
  associatedOpportunityIds: string[];
  startDate: string;
  endDate: string;
  applicationInstructions: string;
  officialCampaignUrl: string;
  isRecurringProgram: boolean;
  recurrenceCadence: CampaignRecurrenceCadence;
  preparationInformation: string;
  programCycles: RecurringProgramCycle[];
}

export interface CampaignStudioStepMeta {
  step: CampaignStudioStep;
  code: string;
  title: string;
  subtitle: string;
}

export const CAMPAIGN_STUDIO_STEPS: CampaignStudioStepMeta[] = [
  {
    step: 1,
    code: '01',
    title: 'Basics & Schedule',
    subtitle: 'Title, type, official portal, and confirmed active window',
  },
  {
    step: 2,
    code: '02',
    title: 'Opportunities & Cycles',
    subtitle: 'Associated listings and recurring application cycles',
  },
  {
    step: 3,
    code: '03',
    title: 'Preparation & Review',
    subtitle: 'Guidance for applicants and moderation submission',
  },
];

export interface CampaignStatusMeta {
  status: CampaignStatus;
  label: string;
  shortLabel: string;
  tone: 'violet' | 'blue' | 'coral' | 'muted';
  publishingSummary: string;
  serverEditableByTenant: boolean;
}

export const CAMPAIGN_STATUS_LIST: CampaignStatus[] = [
  'Draft',
  'Pending Review',
  'Approved',
  'Published',
  'Paused',
  'Completed',
  'Archived',
];

export const CAMPAIGN_STATUS_META: Record<CampaignStatus, CampaignStatusMeta> = {
  Draft: {
    status: 'Draft',
    label: 'Draft',
    shortLabel: 'Draft',
    tone: 'muted',
    publishingSummary:
      'Private draft visible only to your organization until submitted for moderator review.',
    serverEditableByTenant: true,
  },
  'Pending Review': {
    status: 'Pending Review',
    label: 'Pending Review',
    shortLabel: 'In Review',
    tone: 'blue',
    publishingSummary:
      'Submitted to EligibleIQ moderators. Remains hidden from public pages until approved.',
    serverEditableByTenant: true,
  },
  Approved: {
    status: 'Approved',
    label: 'Approved',
    shortLabel: 'Approved',
    tone: 'violet',
    publishingSummary:
      'Approved by moderators and awaiting public visibility publication.',
    serverEditableByTenant: false,
  },
  Published: {
    status: 'Published',
    label: 'Published',
    shortLabel: 'Published',
    tone: 'violet',
    publishingSummary:
      'Live on its public campaign page with associated published opportunities.',
    serverEditableByTenant: false,
  },
  Paused: {
    status: 'Paused',
    label: 'Paused',
    shortLabel: 'Paused',
    tone: 'coral',
    publishingSummary:
      'Temporarily paused and hidden from active public campaign discovery.',
    serverEditableByTenant: false,
  },
  Completed: {
    status: 'Completed',
    label: 'Completed',
    shortLabel: 'Completed',
    tone: 'muted',
    publishingSummary:
      'Recorded cycle window has concluded.',
    serverEditableByTenant: false,
  },
  Archived: {
    status: 'Archived',
    label: 'Archived',
    shortLabel: 'Archived',
    tone: 'muted',
    publishingSummary:
      'Archived for organizational history and excluded from public pages.',
    serverEditableByTenant: false,
  },
};

export type CampaignLibrarySort =
  | 'status_priority'
  | 'start_asc'
  | 'updated_desc'
  | 'title_asc';

export const CAMPAIGN_SORT_OPTIONS: {
  value: CampaignLibrarySort;
  label: string;
}[] = [
  { value: 'status_priority', label: 'Workflow Priority' },
  { value: 'start_asc', label: 'Soonest Start Date' },
  { value: 'updated_desc', label: 'Recently Updated' },
  { value: 'title_asc', label: 'Title (A–Z)' },
];

const STATUS_PRIORITY_ORDER: Record<CampaignStatus, number> = {
  'Pending Review': 1,
  Draft: 2,
  Published: 3,
  Approved: 4,
  Paused: 5,
  Completed: 6,
  Archived: 7,
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns a strictly blank campaign draft.
 * Never prefills invented dates, URLs, instructions, preparation guidance, or cycles.
 */
export function createEmptyCampaignDraft(): CampaignDraftInput {
  return {
    title: '',
    description: '',
    campaignType: CAMPAIGN_TYPES[0],
    associatedOpportunityIds: [],
    startDate: '',
    endDate: '',
    applicationInstructions: '',
    officialCampaignUrl: '',
    isRecurringProgram: false,
    recurrenceCadence: 'Annual',
    preparationInformation: '',
    programCycles: [],
  };
}

/**
 * Returns a blank application cycle row without inventing any dates or labels.
 */
export function createEmptyProgramCycle(index: number): RecurringProgramCycle {
  const randomSuffix = Math.random().toString(36).slice(2, 6);
  return {
    id: `cycle-${index + 1}-${randomSuffix}`,
    cycleLabel: '',
    openingDate: '',
    closingDate: '',
    preparationNotes: '',
  };
}

/**
 * Hydrates the studio editor from an existing persisted campaign record.
 */
export function createCampaignDraftFromRecord(
  campaign: OrganizationCampaignRecord
): CampaignDraftInput {
  const cadence =
    campaign.recurrenceCadence &&
    CAMPAIGN_RECURRENCE_CADENCES.includes(campaign.recurrenceCadence)
      ? campaign.recurrenceCadence
      : 'Annual';

  return {
    title: campaign.title || '',
    description: campaign.description || '',
    campaignType: campaign.campaignType || CAMPAIGN_TYPES[0],
    associatedOpportunityIds: Array.isArray(campaign.associatedOpportunityIds)
      ? [...campaign.associatedOpportunityIds]
      : [],
    startDate: campaign.startDate || '',
    endDate: campaign.endDate || '',
    applicationInstructions: campaign.applicationInstructions || '',
    officialCampaignUrl: campaign.officialCampaignUrl || '',
    isRecurringProgram: Boolean(campaign.isRecurringProgram),
    recurrenceCadence: cadence,
    preparationInformation: campaign.preparationInformation || '',
    programCycles: Array.isArray(campaign.programCycles)
      ? campaign.programCycles.map((cycle) => ({
          id: cycle.id,
          cycleLabel: cycle.cycleLabel,
          openingDate: cycle.openingDate,
          closingDate: cycle.closingDate,
          preparationNotes: cycle.preparationNotes || '',
        }))
      : [],
  };
}

export function isCampaignEditableByTenant(
  campaign: Pick<OrganizationCampaignRecord, 'status'>
): boolean {
  return CAMPAIGN_STATUS_META[campaign.status]?.serverEditableByTenant ?? false;
}

const STEP_1_ERROR_FIELDS = new Set([
  'title',
  'description',
  'campaignType',
  'startDate',
  'endDate',
  'officialCampaignUrl',
]);

const STEP_2_ERROR_FIELDS = new Set([
  'associatedOpportunityIds',
  'recurrenceCadence',
  'programCycles',
]);

export function getCampaignStepErrorCounts(
  errors: Record<string, string>
): Record<CampaignStudioStep, number> {
  const counts: Record<CampaignStudioStep, number> = { 1: 0, 2: 0, 3: 0 };
  for (const key of Object.keys(errors)) {
    if (key === 'form') continue;
    if (STEP_1_ERROR_FIELDS.has(key)) {
      counts[1] += 1;
    } else if (
      STEP_2_ERROR_FIELDS.has(key) ||
      key.startsWith('programCycles.')
    ) {
      counts[2] += 1;
    } else {
      counts[3] += 1;
    }
  }
  return counts;
}

export function findEarliestCampaignStepWithErrors(
  errors: Record<string, string>
): CampaignStudioStep | null {
  const counts = getCampaignStepErrorCounts(errors);
  if (counts[1] > 0) return 1;
  if (counts[2] > 0) return 2;
  if (counts[3] > 0) return 3;
  return null;
}

export function countCampaignsByStatus(
  campaigns: OrganizationCampaignRecord[],
  organizationId: string
): Record<CampaignStatus, number> {
  const tenantCampaigns = filterRecordsByTenant(campaigns, organizationId);
  const counts: Record<CampaignStatus, number> = {
    Draft: 0,
    'Pending Review': 0,
    Approved: 0,
    Published: 0,
    Paused: 0,
    Completed: 0,
    Archived: 0,
  };
  for (const camp of tenantCampaigns) {
    if (camp.status in counts) {
      counts[camp.status] += 1;
    }
  }
  return counts;
}

export function filterAndSortOrganizationCampaigns(params: {
  campaigns: OrganizationCampaignRecord[];
  organizationId: string;
  query?: string;
  statusFilter?: 'all' | CampaignStatus;
  recurringOnly?: boolean;
  sort?: CampaignLibrarySort;
}): OrganizationCampaignRecord[] {
  const {
    campaigns,
    organizationId,
    query = '',
    statusFilter = 'all',
    recurringOnly = false,
    sort = 'status_priority',
  } = params;

  const tenantCampaigns = filterRecordsByTenant(campaigns, organizationId);
  const normalizedQuery = query.trim().toLowerCase();

  const filtered = tenantCampaigns.filter((camp) => {
    if (statusFilter !== 'all' && camp.status !== statusFilter) return false;
    if (recurringOnly && !camp.isRecurringProgram) return false;
    if (!normalizedQuery) return true;

    const cycleHaystack = (camp.programCycles || [])
      .map((c) => `${c.cycleLabel} ${c.openingDate} ${c.closingDate}`)
      .join(' ');
    const haystack = [
      camp.title,
      camp.description,
      camp.campaignType,
      camp.status,
      camp.recurrenceCadence || '',
      camp.preparationInformation || '',
      camp.startDate,
      camp.endDate,
      cycleHaystack,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  return [...filtered].sort((a, b) => {
    if (sort === 'title_asc') {
      return a.title.localeCompare(b.title);
    }
    if (sort === 'start_asc') {
      return (a.startDate || '9999-12-31').localeCompare(
        b.startDate || '9999-12-31'
      );
    }
    if (sort === 'updated_desc') {
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    }
    const prioDiff =
      (STATUS_PRIORITY_ORDER[a.status] ?? 99) -
      (STATUS_PRIORITY_ORDER[b.status] ?? 99);
    if (prioDiff !== 0) return prioDiff;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

function parseIsoDayUtc(value: string): number | null {
  if (!ISO_DATE_RE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt.getTime();
}

export function computeExplicitDaySpan(
  startDate: string,
  endDate: string
): number | null {
  const startMs = parseIsoDayUtc(startDate);
  const endMs = parseIsoDayUtc(endDate);
  if (startMs === null || endMs === null || endMs < startMs) return null;
  return Math.round((endMs - startMs) / 86_400_000) + 1;
}

export interface CampaignTimelineCycleEntry {
  id: string;
  cycleLabel: string;
  openingDate: string;
  closingDate: string;
  durationDays: number | null;
  preparationNotes?: string;
}

export interface CampaignTimelineView {
  windowStart: string | null;
  windowEnd: string | null;
  windowDurationDays: number | null;
  isRecurringProgram: boolean;
  recurrenceCadence: CampaignRecurrenceCadence | null;
  cycles: CampaignTimelineCycleEntry[];
}

/**
 * Builds an honest visual timeline using ONLY explicitly recorded dates.
 * Never fabricates past or future application cycles.
 */
export function buildCampaignTimelineView(
  campaign: Pick<
    OrganizationCampaignRecord,
    | 'startDate'
    | 'endDate'
    | 'isRecurringProgram'
    | 'recurrenceCadence'
    | 'programCycles'
  >
): CampaignTimelineView {
  const windowStart =
    parseIsoDayUtc(campaign.startDate || '') !== null
      ? campaign.startDate
      : null;
  const windowEnd =
    parseIsoDayUtc(campaign.endDate || '') !== null ? campaign.endDate : null;

  const windowDurationDays =
    windowStart && windowEnd
      ? computeExplicitDaySpan(windowStart, windowEnd)
      : null;

  const rawCycles = Array.isArray(campaign.programCycles)
    ? campaign.programCycles
    : [];

  const cycles: CampaignTimelineCycleEntry[] = rawCycles
    .filter(
      (c) =>
        Boolean(c.cycleLabel?.trim()) &&
        parseIsoDayUtc(c.openingDate) !== null &&
        parseIsoDayUtc(c.closingDate) !== null &&
        c.openingDate <= c.closingDate
    )
    .map((c) => ({
      id: c.id,
      cycleLabel: c.cycleLabel.trim(),
      openingDate: c.openingDate,
      closingDate: c.closingDate,
      durationDays: computeExplicitDaySpan(c.openingDate, c.closingDate),
      ...(c.preparationNotes?.trim()
        ? { preparationNotes: c.preparationNotes.trim() }
        : {}),
    }))
    .sort((a, b) => a.openingDate.localeCompare(b.openingDate));

  return {
    windowStart,
    windowEnd,
    windowDurationDays,
    isRecurringProgram: Boolean(campaign.isRecurringProgram),
    recurrenceCadence:
      campaign.isRecurringProgram && campaign.recurrenceCadence
        ? campaign.recurrenceCadence
        : null,
    cycles,
  };
}
