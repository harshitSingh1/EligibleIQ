import type {
  AcademicStage,
  DeadlineType,
  OpportunityCategory,
  OpportunityRecord,
  WorkMode,
} from '@/lib/opportunities-data';
import {
  filterRecordsByTenant,
  validateOrganizationOpportunityInput,
  VERIFICATION_STATUS_EXPLANATIONS,
  type OrganizationAccount,
  type OrganizationCampaignRecord,
  type OrganizationMemberRecord,
  type OrganizationOpportunitySubmission,
} from '@/lib/organizations/organization-engine';

export type OpportunityStudioStep = 1 | 2 | 3 | 4 | 5 | 6;

export interface OpportunityStudioStepMeta {
  step: OpportunityStudioStep;
  code: string;
  label: string;
  shortLabel: string;
  description: string;
  fields: string[];
}

export const OPPORTUNITY_STUDIO_STEPS: OpportunityStudioStepMeta[] = [
  {
    step: 1,
    code: '01',
    label: 'Basics & Summary',
    shortLabel: 'Basics',
    description: 'Title, category, classification, tags and program overview.',
    fields: ['title', 'category', 'classification', 'tags', 'summary'],
  },
  {
    step: 2,
    code: '02',
    label: 'Eligibility Criteria',
    shortLabel: 'Eligibility',
    description: 'Academic stages, degrees, graduation years, exam and skills.',
    fields: [
      'eligibleStages',
      'eligibleDegrees',
      'eligibleBranches',
      'eligibleBatches',
      'maxExperienceMonths',
      'requiredExam',
      'requiredSkills',
      'locationRestrictions',
      'otherEligibilityCriteria',
    ],
  },
  {
    step: 3,
    code: '03',
    label: 'Application & Dates',
    shortLabel: 'Application',
    description:
      'Application URL, deadline, assessment date, fee, selection stages and documents.',
    fields: [
      'applicationUrl',
      'openingDate',
      'assessmentDate',
      'deadline',
      'deadlineType',
      'applicationFee',
      'selectionProcess',
      'requiredDocuments',
      'applicationInstructions',
    ],
  },
  {
    step: 4,
    code: '04',
    label: 'Compensation & Logistics',
    shortLabel: 'Logistics',
    description: 'Work mode, location, stipend or grant, duration and milestones.',
    fields: [
      'workMode',
      'location',
      'compensation',
      'compensationType',
      'duration',
      'benefits',
      'importantDates',
    ],
  },
  {
    step: 5,
    code: '05',
    label: 'Official Source & Notes',
    shortLabel: 'Source',
    description:
      'Canonical source link, references and private notes for moderators.',
    fields: [
      'officialSourceUrl',
      'sourcePublicationDate',
      'supportingReferences',
      'clarificationContact',
      'notesForReviewer',
      'organizationChangeResponse',
    ],
  },
  {
    step: 6,
    code: '06',
    label: 'Final Review & Submit',
    shortLabel: 'Review',
    description: 'Confirm student-facing details and submit for editorial moderation.',
    fields: ['form'],
  },
];

export const DEADLINE_TYPES: DeadlineType[] = [
  'Officially announced',
  'Rolling applications',
  'Extended',
  'Historically estimated',
];

export const COMPENSATION_TYPES: OpportunityRecord['compensationType'][] = [
  'Stipend',
  'Salary',
  'Grant / Scholarship',
  'Prize Pool',
  'Unpaid / Academic',
];

/**
 * Returns a strictly blank opportunity draft with zero fabricated dates,
 * stipends, qualifications, fees, exams, or benefits.
 */
export function createEmptyOpportunityStudioDraft(): Partial<OrganizationOpportunitySubmission> {
  return {
    title: '',
    category: 'Internships',
    classification: '',
    summary: '',
    tags: [],
    eligibleStages: [],
    eligibleDegrees: [],
    eligibleBranches: [],
    eligibleBatches: [],
    maxExperienceMonths: undefined,
    requiredSkills: [],
    locationRestrictions: '',
    otherEligibilityCriteria: '',
    requiredExam: '',
    applicationUrl: '',
    openingDate: '',
    assessmentDate: '',
    applicationFee: '',
    deadline: '',
    deadlineType: 'Officially announced',
    applicationInstructions: '',
    selectionProcess: '',
    requiredDocuments: [],
    workMode: 'Hybrid',
    location: '',
    compensation: '',
    compensationType: undefined,
    duration: '',
    benefits: '',
    importantDates: '',
    officialSourceUrl: '',
    sourcePublicationDate: '',
    supportingReferences: '',
    clarificationContact: '',
    notesForReviewer: '',
    organizationChangeResponse: '',
  };
}

/**
 * Parses a comma-separated input into clean, deduplicated tokens.
 */
export function parseCommaSeparatedList(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export interface ParsedGraduationYears {
  years: number[];
  invalidTokens: string[];
  error?: string;
}

/**
 * Parses a comma- or semicolon-separated graduation years field.
 * - Blank or whitespace-only input produces `years: []` with zero fabricated years.
 * - Invalid or out-of-range tokens (outside 2018-2035) are explicitly flagged rather
 *   than silently discarded.
 */
export function parseGraduationYearsInput(raw: string): ParsedGraduationYears {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { years: [], invalidTokens: [] };
  }

  const tokens = trimmed
    .split(/[,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const validSet = new Set<number>();
  const invalidTokens: string[] = [];

  for (const token of tokens) {
    if (!/^\d{4}$/.test(token)) {
      invalidTokens.push(token);
      continue;
    }
    const num = Number(token);
    if (!Number.isInteger(num) || num < 2018 || num > 2035) {
      invalidTokens.push(token);
      continue;
    }
    validSet.add(num);
  }

  const years = Array.from(validSet).sort((a, b) => a - b);

  if (invalidTokens.length > 0) {
    return {
      years,
      invalidTokens,
      error: `Invalid graduation year(s): ${invalidTokens.join(', ')}. Use 4-digit years between 2018 and 2035 (e.g. 2026, 2027).`,
    };
  }

  return { years, invalidTokens: [] };
}

export function getOpportunityStepErrorCounts(
  errors: Record<string, string>
): Record<OpportunityStudioStep, number> {
  const counts: Record<OpportunityStudioStep, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
  };
  for (const key of Object.keys(errors)) {
    if (!errors[key]) continue;
    const owner = OPPORTUNITY_STUDIO_STEPS.find((s) => s.fields.includes(key));
    if (owner) {
      counts[owner.step] += 1;
    } else {
      counts[6] += 1;
    }
  }
  return counts;
}

export function findEarliestOpportunityStepWithErrors(
  errors: Record<string, string>
): OpportunityStudioStep | null {
  const counts = getOpportunityStepErrorCounts(errors);
  for (const meta of OPPORTUNITY_STUDIO_STEPS) {
    if (counts[meta.step] > 0) return meta.step;
  }
  return null;
}

export function validateOpportunityStudioDraft(params: {
  form: Partial<OrganizationOpportunitySubmission>;
  degreesText: string;
  branchesText: string;
  batchesText: string;
  skillsText: string;
  tagsText: string;
  documentsText: string;
}): {
  valid: boolean;
  errors: Record<string, string>;
  warnings: string[];
  parsed: {
    eligibleDegrees: string[];
    eligibleBranches: string[];
    eligibleBatches: number[];
    requiredSkills: string[];
    tags: string[];
    requiredDocuments: string[];
  };
  stepErrorCounts: Record<OpportunityStudioStep, number>;
  earliestErrorStep: OpportunityStudioStep | null;
} {
  const eligibleDegrees = parseCommaSeparatedList(params.degreesText);
  const eligibleBranches = parseCommaSeparatedList(params.branchesText);
  const batchesResult = parseGraduationYearsInput(params.batchesText);
  const requiredSkills = parseCommaSeparatedList(params.skillsText);
  const tags = parseCommaSeparatedList(params.tagsText);
  const requiredDocuments = parseCommaSeparatedList(params.documentsText);

  const canonical = validateOrganizationOpportunityInput({
    ...params.form,
    eligibleDegrees,
    eligibleBranches,
    eligibleBatches: batchesResult.years,
    requiredSkills,
    tags,
    requiredDocuments,
  });

  const mergedErrors: Record<string, string> = { ...canonical.errors };
  if (batchesResult.error) {
    mergedErrors.eligibleBatches = batchesResult.error;
  }

  const stepErrorCounts = getOpportunityStepErrorCounts(mergedErrors);
  const earliestErrorStep = findEarliestOpportunityStepWithErrors(mergedErrors);

  return {
    valid: Object.keys(mergedErrors).length === 0,
    errors: mergedErrors,
    warnings: canonical.warnings,
    parsed: {
      eligibleDegrees,
      eligibleBranches,
      eligibleBatches: batchesResult.years,
      requiredSkills,
      tags,
      requiredDocuments,
    },
    stepErrorCounts,
    earliestErrorStep,
  };
}

/**
 * Strictly student-facing live preview model.
 * PRIVACY & INTEGRITY GUARANTEE:
 * - Never exposes `notesForReviewer`, `organizationChangeResponse`, `clarificationContact`,
 *   `reviewerFeedback`, `rejectionReason`, `submittedByEmail`, `submittedByUid`, or internal IDs.
 * - Never presents an unreviewed draft as published or live.
 */
export interface SanitizedOpportunityDraftPreview {
  publicationBadge: string;
  organizationName: string;
  organizationVerified: boolean;
  title: string;
  category: OpportunityCategory | string;
  classification: string;
  summary: string;
  workMode: WorkMode | string;
  location: string;
  compensation: string;
  compensationType: string;
  applicationFee: string;
  duration: string;
  openingDate: string;
  assessmentDate: string;
  deadline: string;
  deadlineType: string;
  importantDates: string;
  eligibleStages: AcademicStage[];
  eligibleDegrees: string[];
  eligibleBranches: string[];
  eligibleBatches: number[];
  requiredExam: string;
  requiredSkills: string[];
  locationRestrictions: string;
  otherEligibilityCriteria: string;
  selectionProcess: string;
  requiredDocuments: string[];
  benefits: string;
  applicationUrl: string;
  officialSourceUrl: string;
  tags: string[];
}

export function buildSanitizedDraftPreview(params: {
  organizationName: string;
  organizationVerified: boolean;
  form: Partial<OrganizationOpportunitySubmission>;
  degreesText: string;
  branchesText: string;
  batchesText: string;
  skillsText: string;
  tagsText: string;
  documentsText: string;
  isEditingExisting?: boolean;
}): SanitizedOpportunityDraftPreview {
  const { form } = params;
  const batches = parseGraduationYearsInput(params.batchesText).years;

  return {
    publicationBadge: params.isEditingExisting
      ? 'Revision draft · requires moderation'
      : 'Draft · not published',
    organizationName: params.organizationName,
    organizationVerified: params.organizationVerified,
    title: (form.title || '').trim(),
    category: form.category || '',
    classification: (form.classification || '').trim(),
    summary: (form.summary || '').trim(),
    workMode: form.workMode || '',
    location: (form.location || '').trim(),
    compensation: (form.compensation || '').trim(),
    compensationType: form.compensationType || '',
    applicationFee: (form.applicationFee || '').trim(),
    duration: (form.duration || '').trim(),
    openingDate: (form.openingDate || '').trim(),
    assessmentDate: (form.assessmentDate || '').trim(),
    deadline: (form.deadline || '').trim(),
    deadlineType: form.deadlineType || '',
    importantDates: (form.importantDates || '').trim(),
    eligibleStages: form.eligibleStages ? [...form.eligibleStages] : [],
    eligibleDegrees: parseCommaSeparatedList(params.degreesText),
    eligibleBranches: parseCommaSeparatedList(params.branchesText),
    eligibleBatches: batches,
    requiredExam: (form.requiredExam || '').trim(),
    requiredSkills: parseCommaSeparatedList(params.skillsText),
    locationRestrictions: (form.locationRestrictions || '').trim(),
    otherEligibilityCriteria: (form.otherEligibilityCriteria || '').trim(),
    selectionProcess: (form.selectionProcess || '').trim(),
    requiredDocuments: parseCommaSeparatedList(params.documentsText),
    benefits: (form.benefits || '').trim(),
    applicationUrl: (form.applicationUrl || '').trim(),
    officialSourceUrl: (form.officialSourceUrl || '').trim(),
    tags: parseCommaSeparatedList(params.tagsText),
  };
}

// ============================================================================
// D05.03 ACTION-FIRST DASHBOARD VIEW MODEL (REAL TENANT DATA ONLY)
// ============================================================================

export type DashboardActionTone = 'coral' | 'violet' | 'blue';

export interface DashboardPriorityAction {
  id: string;
  tone: DashboardActionTone;
  eyebrow: string;
  title: string;
  detail: string;
  ctaLabel: string;
  target:
    | { kind: 'tab'; tab: 'verification' | 'submissions' | 'opportunities' }
    | { kind: 'edit_submission'; submissionId: string }
    | { kind: 'new_opportunity' };
}

export interface DashboardDeadlineItem {
  id: string;
  title: string;
  category: OpportunityCategory;
  deadline: string;
  daysRemaining: number;
  workflowState: OrganizationOpportunitySubmission['workflowState'];
  isUrgent: boolean;
}

export interface OrganizationDashboardActionSummary {
  priorityActions: DashboardPriorityAction[];
  needsChanges: OrganizationOpportunitySubmission[];
  pendingReview: OrganizationOpportunitySubmission[];
  published: OrganizationOpportunitySubmission[];
  drafts: OrganizationOpportunitySubmission[];
  upcomingDeadlines: DashboardDeadlineItem[];
  activeCampaigns: OrganizationCampaignRecord[];
}

function parseIsoDayMs(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return null;
  const ms = Date.parse(`${iso.trim()}T00:00:00Z`);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Builds the action-first D05.03 dashboard model strictly scoped to `organization.id`.
 * Never fabricates metrics, student view counts, or deadlines.
 */
export function buildOrganizationDashboardActions(params: {
  organization: OrganizationAccount;
  membership: OrganizationMemberRecord;
  submissions: OrganizationOpportunitySubmission[];
  campaigns: OrganizationCampaignRecord[];
  canCreateEditOpportunity: boolean;
  referenceDateIso?: string;
}): OrganizationDashboardActionSummary {
  const {
    organization,
    submissions,
    campaigns,
    canCreateEditOpportunity,
    referenceDateIso,
  } = params;

  const tenantSubmissions = filterRecordsByTenant(submissions, organization.id);
  const tenantCampaigns = filterRecordsByTenant(campaigns, organization.id);

  const needsChanges = tenantSubmissions.filter(
    (s) => s.workflowState === 'needs_changes'
  );
  const pendingReview = tenantSubmissions.filter(
    (s) => s.workflowState === 'pending_review'
  );
  const published = tenantSubmissions.filter(
    (s) => s.workflowState === 'published'
  );
  const drafts = tenantSubmissions.filter((s) => s.workflowState === 'draft');
  const activeCampaigns = tenantCampaigns.filter(
    (c) => c.status === 'Published' || c.status === 'Pending Review'
  );

  const todayIso =
    referenceDateIso && /^\d{4}-\d{2}-\d{2}$/.test(referenceDateIso)
      ? referenceDateIso
      : new Date().toISOString().slice(0, 10);
  const todayMs = parseIsoDayMs(todayIso) ?? Date.now();

  const upcomingDeadlines: DashboardDeadlineItem[] = tenantSubmissions
    .filter(
      (s) =>
        s.workflowState === 'published' ||
        s.workflowState === 'pending_review' ||
        s.workflowState === 'approved'
    )
    .map((s) => {
      const deadlineMs = parseIsoDayMs(s.deadline);
      if (deadlineMs === null) return null;
      const daysRemaining = Math.ceil((deadlineMs - todayMs) / 86_400_000);
      if (daysRemaining < 0) return null;
      return {
        id: s.id,
        title: s.title,
        category: s.category,
        deadline: s.deadline,
        daysRemaining,
        workflowState: s.workflowState,
        isUrgent: daysRemaining <= 7,
      };
    })
    .filter((item): item is DashboardDeadlineItem => item !== null)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const priorityActions: DashboardPriorityAction[] = [];

  // 1. Requested changes from moderators (highest immediate action)
  for (const sub of needsChanges.slice(0, 2)) {
    priorityActions.push({
      id: `changes-${sub.id}`,
      tone: 'coral',
      eyebrow: 'Changes requested',
      title: sub.title,
      detail:
        sub.reviewerFeedback?.trim() ||
        'Moderator requested updates before this listing can be published.',
      ctaLabel: canCreateEditOpportunity ? 'Update & Resubmit' : 'Review Status',
      target: canCreateEditOpportunity
        ? { kind: 'edit_submission', submissionId: sub.id }
        : { kind: 'tab', tab: 'submissions' },
    });
  }

  // 2. Organization verification attention
  if (organization.verificationStatus !== 'Verified') {
    const info =
      VERIFICATION_STATUS_EXPLANATIONS[organization.verificationStatus];
    const isUrgentVerif =
      organization.verificationStatus === 'Needs More Information' ||
      organization.verificationStatus === 'Not Submitted' ||
      organization.verificationStatus === 'Rejected' ||
      organization.verificationStatus === 'Suspended';
    priorityActions.push({
      id: `verif-${organization.id}`,
      tone: isUrgentVerif ? 'coral' : 'violet',
      eyebrow: `Verification · ${organization.verificationStatus}`,
      title: info.headline,
      detail:
        organization.verificationDecisionReason?.trim() || info.description,
      ctaLabel: 'Open Verification',
      target: { kind: 'tab', tab: 'verification' },
    });
  }

  // 3. Urgent upcoming deadlines (<= 7 days)
  const urgentDeadline = upcomingDeadlines.find((d) => d.isUrgent);
  if (urgentDeadline) {
    priorityActions.push({
      id: `deadline-${urgentDeadline.id}`,
      tone: 'blue',
      eyebrow:
        urgentDeadline.daysRemaining === 0
          ? 'Closes today'
          : `Closes in ${urgentDeadline.daysRemaining}d`,
      title: urgentDeadline.title,
      detail: `Confirmed application deadline is ${urgentDeadline.deadline}. Review official links or request an extension if dates changed.`,
      ctaLabel: canCreateEditOpportunity ? 'Review Listing' : 'Open Listings',
      target: canCreateEditOpportunity
        ? { kind: 'edit_submission', submissionId: urgentDeadline.id }
        : { kind: 'tab', tab: 'opportunities' },
    });
  }

  // 4. Pending moderation reviews
  if (pendingReview.length > 0) {
    priorityActions.push({
      id: `pending-review-${organization.id}`,
      tone: 'violet',
      eyebrow: 'In moderation queue',
      title: `${pendingReview.length} listing${pendingReview.length === 1 ? '' : 's'} awaiting review`,
      detail:
        'Moderators verify eligibility rules, deadlines and official source URLs before publishing to students.',
      ctaLabel: 'Track Reviews',
      target: { kind: 'tab', tab: 'submissions' },
    });
  }

  // 5. Drafts ready to finish
  if (drafts.length > 0 && priorityActions.length < 4) {
    priorityActions.push({
      id: `drafts-${organization.id}`,
      tone: 'blue',
      eyebrow: 'Unfinished draft',
      title: drafts[0].title || 'Untitled opportunity draft',
      detail:
        drafts.length === 1
          ? 'Saved locally in your organization workspace and not visible to students.'
          : `${drafts.length} drafts saved in your workspace. Finish required fields to submit for moderation.`,
      ctaLabel: canCreateEditOpportunity ? 'Continue Draft' : 'View Drafts',
      target: canCreateEditOpportunity
        ? { kind: 'edit_submission', submissionId: drafts[0].id }
        : { kind: 'tab', tab: 'submissions' },
    });
  }

  return {
    priorityActions,
    needsChanges,
    pendingReview,
    published,
    drafts,
    upcomingDeadlines,
    activeCampaigns,
  };
}
