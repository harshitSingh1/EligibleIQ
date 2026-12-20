/**
 * EligibleIQ Unified Moderation & Verification Domain Engine (D06.05)
 *
 * Pure, deterministic helpers that unify five operational queues into one
 * prioritized, evidence-first moderation inbox:
 *   1. Opportunity Reviews (CMS & organization submissions)
 *   2. Durable Ingestion Staging (new discoveries & material change proposals)
 *   3. Organization Verification (domain, authority & org-type evidence checks)
 *   4. Campaign Approvals (recruitment drives, cohorts & recurring programs)
 *   5. Student Reports (broken links, scams, outdated dates, misleading info)
 *
 * Security & truthfulness invariants:
 * - Never invent evidence, revision history, or private verification documents.
 * - Never imply that HTTP 200 establishes official authenticity.
 * - Never expose private verification documents or internal reviewer notes publicly.
 * - Always preserve self-approval restrictions and mandatory decision reasons.
 */

import { countOpenAvailabilityReports } from '@/lib/admin/application-feedback-analytics';
import {
  detectDuplicateOpportunities,
  getCanonicalLifecycleStatus,
  validateSafeExternalUrlForCheck,
  type AdminAuditEvent,
  type OpportunityLifecycleStatus,
} from '@/lib/admin/admin-engine';
import {
  ORG_TYPE_VERIFICATION_REQUIREMENTS,
  type OrganizationAccount,
  type OrganizationCampaignRecord,
  type OrganizationOpportunitySubmission,
  type OrganizationVerificationRequirementSpec,
} from '@/lib/organizations/organization-engine';
import type {
  DurableRawRecordDocument,
  DurableIngestionStagingItem,
} from '@/lib/ingestion/durable-firestore-store';
import type {
  IssueReportRecord,
  OpportunityRecord,
} from '@/lib/opportunities-data';

export type ModerationQueueKind =
  | 'opportunity'
  | 'staging'
  | 'organization'
  | 'campaign'
  | 'report';

export type ModerationSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface UnifiedModerationInboxItem {
  key: string;
  kind: ModerationQueueKind;
  entityId: string;
  title: string;
  subtitle: string;
  statusLabel: string;
  actionable: boolean;
  severity: ModerationSeverity;
  priorityScore: number;
  createdAtIso: string | null;
  reviewAgeHours: number | null;
  reviewAgeLabel: string;
  attentionReasons: string[];
  searchHaystack: string;
}

export interface ModerationInboxFilters {
  query: string;
  kind: ModerationQueueKind | 'all';
  severity: ModerationSeverity | 'all';
  scope: 'actionable' | 'all' | 'resolved';
  sort: 'priority_desc' | 'oldest_first' | 'newest_first';
}

export interface OpportunityReviewSectionItem {
  id:
    | 'eligibility'
    | 'compensation'
    | 'fees'
    | 'deadlines'
    | 'assessment'
    | 'links'
    | 'authenticity';
  title: string;
  status: 'verified_data' | 'needs_check' | 'missing';
  facts: Array<{ label: string; value: string }>;
  warningNote?: string;
}

export interface OpportunityEvidenceAudit {
  sections: OpportunityReviewSectionItem[];
  missingFields: string[];
  duplicateCandidates: Array<{
    id: string;
    title: string;
    organization: string;
    reason: string;
    status: OpportunityLifecycleStatus;
  }>;
  urlSafety: {
    officialSafe: boolean;
    officialError?: string;
    applicationSafe: boolean;
    applicationError?: string;
    sameHost: boolean;
  };
  revisionHistory: Array<{
    timestamp: string;
    actor: string;
    action: string;
    summary: string;
  }>;
  resubmissionNotes: Array<{
    timestamp: string;
    author: string;
    note: string;
  }>;
}

export interface OrganizationVerificationEvidenceAudit {
  requirementSpec: OrganizationVerificationRequirementSpec;
  websiteUrlSafe: boolean;
  websiteHost: string | null;
  contactEmailDomain: string | null;
  representativeEmailDomain: string | null;
  contactDomainAligned: boolean;
  representativeDomainAligned: boolean;
  registrationProvided: boolean;
  authorityProofProvided: boolean;
  supportingReferencesProvided: boolean;
  privateDocumentCapability: 'unavailable_by_design';
  privateDocumentCapabilityNote: string;
  gaps: string[];
  recordedDecisionHistory: Array<{
    timestamp: string;
    actor: string;
    action: string;
    stateTransition: string;
    reason: string;
  }>;
}

export interface ModerationInboxCounts {
  totalActionable: number;
  byKind: Record<ModerationQueueKind, number>;
  criticalCount: number;
  highCount: number;
}

const SEVERITY_WEIGHT: Record<ModerationSeverity, number> = {
  critical: 100,
  high: 70,
  medium: 40,
  low: 15,
};

function parseTimestampMs(raw?: string | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isoCandidate = trimmed.includes('IST')
    ? trimmed.replace(/\s*IST$/i, ' GMT+0530')
    : trimmed;
  const ms = Date.parse(isoCandidate);
  return Number.isFinite(ms) ? ms : null;
}

export function formatReviewAge(
  timestampIso: string | null,
  referenceMs: number
): { hours: number | null; label: string } {
  const ms = parseTimestampMs(timestampIso);
  if (ms === null) {
    return { hours: null, label: 'Timestamp unavailable' };
  }
  const diffHours = Math.max(0, Math.floor((referenceMs - ms) / (1000 * 60 * 60)));
  if (diffHours < 1) return { hours: 0, label: 'Under 1h' };
  if (diffHours < 24) return { hours: diffHours, label: `${diffHours}h waiting` };
  const days = Math.floor(diffHours / 24);
  if (days < 14) return { hours: diffHours, label: `${days}d waiting` };
  const weeks = Math.floor(days / 7);
  return { hours: diffHours, label: `${weeks}w waiting` };
}

function extractHostname(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    return new URL(rawUrl.trim()).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function extractEmailDomain(rawEmail?: string): string | null {
  if (!rawEmail) return null;
  const parts = rawEmail.trim().toLowerCase().split('@');
  if (parts.length !== 2 || !parts[1]) return null;
  return parts[1];
}

function domainsAlign(host: string | null, emailDomain: string | null): boolean {
  if (!host || !emailDomain) return false;
  return (
    host === emailDomain ||
    host.endsWith(`.${emailDomain}`) ||
    emailDomain.endsWith(`.${host}`)
  );
}

/**
 * Builds the unified prioritized review inbox from authoritative server records.
 */
export function buildUnifiedModerationInbox(params: {
  opportunities: OpportunityRecord[];
  stagingItems: DurableIngestionStagingItem[];
  organizations: OrganizationAccount[];
  submissions: OrganizationOpportunitySubmission[];
  campaigns: OrganizationCampaignRecord[];
  reports: IssueReportRecord[];
  referenceMs?: number;
}): UnifiedModerationInboxItem[] {
  const {
    opportunities,
    stagingItems,
    organizations,
    submissions,
    campaigns,
    reports,
    referenceMs = Date.now(),
  } = params;

  const submissionByOppId = new Map<string, OrganizationOpportunitySubmission>();
  for (const sub of submissions) {
    if (sub.id) {
      submissionByOppId.set(sub.id, sub);
    }
  }

  const items: UnifiedModerationInboxItem[] = [];

  // 1. Opportunities requiring review, resubmission check, or verification attention
  for (const opp of opportunities) {
    if (opp.isDemoData) continue;
    const lc = getCanonicalLifecycleStatus(opp);
    const linkedSub = submissionByOppId.get(opp.id);
    const isResubmission =
      Boolean(linkedSub?.organizationChangeResponse?.trim()) &&
      (lc === 'pending_review' || linkedSub?.workflowState === 'pending_review');
    const isNeedsReviewFlag = opp.verificationStatus === 'needs_review';
    const isActionable =
      lc === 'pending_review' ||
      lc === 'approved' ||
      isNeedsReviewFlag ||
      linkedSub?.workflowState === 'pending_review';

    // Keep archived/rejected/published in 'all'/'resolved' scope for auditability
    const reasons: string[] = [];
    if (lc === 'pending_review') reasons.push('Submitted for moderation review');
    if (isResubmission) {
      reasons.push('Resubmission addressing prior change request');
    }
    if (linkedSub?.materialChangeSummary?.trim()) {
      reasons.push(`Material edit: ${linkedSub.materialChangeSummary.trim()}`);
    }
    if (lc === 'approved') reasons.push('Approved and awaiting final publication gate');
    if (isNeedsReviewFlag) reasons.push('Verification status flagged as Needs Review');
    if (!opp.officialUrl) reasons.push('Missing official source URL');
    if (!opp.verificationNotes && lc !== 'published') {
      reasons.push('No recorded verification evidence notes yet');
    }
    if (reasons.length === 0) {
      reasons.push(`Lifecycle state: ${lc.replace(/_/g, ' ')}`);
    }

    const ts = linkedSub?.submittedAt || opp.lastChecked || null;
    const age = formatReviewAge(ts, referenceMs);
    const severity: ModerationSeverity =
      isResubmission || isNeedsReviewFlag
        ? 'high'
        : lc === 'pending_review'
          ? age.hours !== null && age.hours >= 48
            ? 'high'
            : 'medium'
          : lc === 'approved'
            ? 'medium'
            : 'low';

    const priorityScore =
      (isActionable ? 200 : 0) +
      SEVERITY_WEIGHT[severity] +
      Math.min(48, Math.floor((age.hours || 0) / 2));

    items.push({
      key: `opportunity:${opp.id}`,
      kind: 'opportunity',
      entityId: opp.id,
      title: opp.title,
      subtitle: `${opp.organization} · ${opp.category}`,
      statusLabel: isResubmission ? 'Resubmitted' : opp.status,
      actionable: isActionable,
      severity,
      priorityScore,
      createdAtIso: ts,
      reviewAgeHours: age.hours,
      reviewAgeLabel: age.label,
      attentionReasons: reasons,
      searchHaystack: [
        opp.id,
        opp.title,
        opp.organization,
        opp.category,
        opp.sourceName,
        opp.status,
        ...reasons,
      ]
        .join(' ')
        .toLowerCase(),
    });
  }

  // 2. Durable Ingestion Staging Queue
  for (const stg of stagingItems) {
    const isActionable = stg.status === 'pending_review';
    const reasons: string[] = [];
    if (stg.proposalKind === 'material_change_proposal') {
      reasons.push(
        `Material change proposal (${stg.materialChanges.length} field update${
          stg.materialChanges.length === 1 ? '' : 's'
        })`
      );
    } else {
      reasons.push('New automated ingestion discovery awaiting verification');
    }
    if (stg.validation.duplicateMatchType !== 'none') {
      reasons.push(
        `Duplicate signal: ${stg.validation.duplicateMatchType.replace(/_/g, ' ')} (${Math.round(
          stg.validation.duplicateSimilarityScore * 100
        )}%)`
      );
    }
    if (stg.qualityReport.blockingIssues.length > 0) {
      reasons.push(`${stg.qualityReport.blockingIssues.length} blocking quality check(s)`);
    }

    const hasCriticalChange = stg.materialChanges.some((c) => c.severity === 'critical');
    const severity: ModerationSeverity = hasCriticalChange
      ? 'critical'
      : stg.qualityReport.blockingIssues.length > 0 ||
          stg.validation.duplicateMatchType !== 'none'
        ? 'high'
        : isActionable
          ? 'medium'
          : 'low';

    const age = formatReviewAge(stg.createdAt, referenceMs);
    const priorityScore =
      (isActionable ? 210 : 0) +
      SEVERITY_WEIGHT[severity] +
      Math.min(48, Math.floor((age.hours || 0) / 2));

    items.push({
      key: `staging:${stg.id}`,
      kind: 'staging',
      entityId: stg.id,
      title: stg.proposedOpportunity.title,
      subtitle: `${stg.proposedOpportunity.organization} · Source: ${stg.sourceName}`,
      statusLabel: stg.status.replace(/_/g, ' '),
      actionable: isActionable,
      severity,
      priorityScore,
      createdAtIso: stg.createdAt,
      reviewAgeHours: age.hours,
      reviewAgeLabel: age.label,
      attentionReasons: reasons,
      searchHaystack: [
        stg.id,
        stg.proposedOpportunity.title,
        stg.proposedOpportunity.organization,
        stg.sourceName,
        stg.canonicalUrl,
        ...reasons,
      ]
        .join(' ')
        .toLowerCase(),
    });
  }

  // 3. Organization Verification Queue
  for (const org of organizations) {
    const isActionable =
      org.verificationStatus === 'Pending Verification' ||
      org.verificationStatus === 'Under Review' ||
      org.verificationStatus === 'Needs More Information';

    const evidence = evaluateOrganizationVerificationEvidence(org);
    const reasons: string[] = [];
    if (org.verificationStatus === 'Pending Verification') {
      reasons.push('New organization verification submission');
    } else if (org.verificationStatus === 'Under Review') {
      reasons.push('Active organization verification review');
    } else if (org.verificationStatus === 'Needs More Information') {
      reasons.push('Awaiting or checking follow-up verification evidence');
    }
    if (!evidence.contactDomainAligned || !evidence.representativeDomainAligned) {
      reasons.push('Official domain check differs from contact or representative email');
    }
    if (evidence.gaps.length > 0 && isActionable) {
      reasons.push(`${evidence.gaps.length} required evidence item(s) to confirm`);
    }
    if (reasons.length === 0) {
      reasons.push(`Verification status: ${org.verificationStatus}`);
    }

    const severity: ModerationSeverity =
      isActionable && (!evidence.websiteUrlSafe || !evidence.representativeDomainAligned)
        ? 'high'
        : isActionable
          ? 'medium'
          : 'low';

    const age = formatReviewAge(org.updatedAt || org.createdAt, referenceMs);
    const priorityScore =
      (isActionable ? 205 : 0) +
      SEVERITY_WEIGHT[severity] +
      Math.min(48, Math.floor((age.hours || 0) / 2));

    items.push({
      key: `organization:${org.id}`,
      kind: 'organization',
      entityId: org.id,
      title: org.displayName,
      subtitle: `${org.organizationType} · ${org.legalName}`,
      statusLabel: org.verificationStatus,
      actionable: isActionable,
      severity,
      priorityScore,
      createdAtIso: org.updatedAt || org.createdAt,
      reviewAgeHours: age.hours,
      reviewAgeLabel: age.label,
      attentionReasons: reasons,
      searchHaystack: [
        org.id,
        org.displayName,
        org.legalName,
        org.organizationType,
        org.officialWebsite,
        org.verificationStatus,
        ...reasons,
      ]
        .join(' ')
        .toLowerCase(),
    });
  }

  // 4. Campaign Approvals
  for (const camp of campaigns) {
    const isActionable = camp.status === 'Pending Review';
    const reasons: string[] = [];
    if (isActionable) {
      reasons.push('Campaign submitted for public directory approval');
    } else {
      reasons.push(`Campaign status: ${camp.status}`);
    }
    if (camp.associatedOpportunityIds.length === 0) {
      reasons.push('No linked approved opportunities attached yet');
    }

    const severity: ModerationSeverity = isActionable ? 'medium' : 'low';
    const age = formatReviewAge(camp.updatedAt || camp.createdAt, referenceMs);
    const priorityScore =
      (isActionable ? 195 : 0) +
      SEVERITY_WEIGHT[severity] +
      Math.min(48, Math.floor((age.hours || 0) / 2));

    items.push({
      key: `campaign:${camp.id}`,
      kind: 'campaign',
      entityId: camp.id,
      title: camp.title,
      subtitle: `${camp.organizationName} · ${camp.associatedOpportunityIds.length} linked listing(s)`,
      statusLabel: camp.status,
      actionable: isActionable,
      severity,
      priorityScore,
      createdAtIso: camp.updatedAt || camp.createdAt,
      reviewAgeHours: age.hours,
      reviewAgeLabel: age.label,
      attentionReasons: reasons,
      searchHaystack: [
        camp.id,
        camp.title,
        camp.organizationName,
        camp.slug,
        camp.status,
        ...reasons,
      ]
        .join(' ')
        .toLowerCase(),
    });
  }

  // 5. Student Issue Reports
  const availabilitySignals = countOpenAvailabilityReports(reports);
  for (const rep of reports) {
    const isActionable = rep.status === 'open';
    const highRiskReason = /scam|fake|fraud|fee|broken|expired|misleading/i.test(
      `${rep.reason} ${rep.details}`
    );
    const severity: ModerationSeverity = !isActionable
      ? 'low'
      : highRiskReason
        ? 'critical'
        : 'high';

    const availabilitySignal = isActionable && (rep.reason === 'Broken link' || rep.reason === 'Expired opportunity') ? availabilitySignals.get(rep.opportunityId) : undefined;
    const reasons = [
      `Student report: ${rep.reason}`,
      ...(availabilitySignal && availabilitySignal.distinctReporters > 1 ? [`At least ${availabilitySignal.distinctReporters} distinct accounts reported broken links or closure for this listing (loaded reports only)`] : []),
      ...(isActionable ? ['Requires moderator verification and explicit resolution note'] : []),
    ];

    const age = formatReviewAge(rep.createdAt || null, referenceMs);
    const priorityScore =
      (isActionable ? 230 : 0) +
      Math.min(60, Math.max(0, (availabilitySignal?.distinctReporters ?? 0) - 1) * 15) +
      SEVERITY_WEIGHT[severity] +
      Math.min(48, Math.floor((age.hours || 0) / 2));

    items.push({
      key: `report:${rep.id}`,
      kind: 'report',
      entityId: rep.id,
      title: rep.opportunityTitle,
      subtitle: `Flagged: ${rep.reason}`,
      statusLabel: rep.status === 'open' ? 'Open Report' : rep.status,
      actionable: isActionable,
      severity,
      priorityScore,
      createdAtIso: rep.createdAt || null,
      reviewAgeHours: age.hours,
      reviewAgeLabel: age.label,
      attentionReasons: reasons,
      searchHaystack: [
        rep.id,
        rep.opportunityId,
        rep.opportunityTitle,
        rep.reason,
        rep.details,
        rep.status,
      ]
        .join(' ')
        .toLowerCase(),
    });
  }

  return items;
}

export function filterAndSortModerationInbox(
  items: UnifiedModerationInboxItem[],
  filters: ModerationInboxFilters
): UnifiedModerationInboxItem[] {
  const q = filters.query.trim().toLowerCase();
  const matched = items.filter((item) => {
    if (filters.scope === 'actionable' && !item.actionable) return false;
    if (filters.scope === 'resolved' && item.actionable) return false;
    if (filters.kind !== 'all' && item.kind !== filters.kind) return false;
    if (filters.severity !== 'all' && item.severity !== filters.severity) return false;
    if (q && !item.searchHaystack.includes(q)) return false;
    return true;
  });

  return [...matched].sort((a, b) => {
    if (filters.sort === 'oldest_first') {
      const aH = a.reviewAgeHours ?? -1;
      const bH = b.reviewAgeHours ?? -1;
      if (bH !== aH) return bH - aH;
      return b.priorityScore - a.priorityScore;
    }
    if (filters.sort === 'newest_first') {
      const aMs = parseTimestampMs(a.createdAtIso) ?? 0;
      const bMs = parseTimestampMs(b.createdAtIso) ?? 0;
      if (bMs !== aMs) return bMs - aMs;
      return b.priorityScore - a.priorityScore;
    }
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    return (b.reviewAgeHours ?? 0) - (a.reviewAgeHours ?? 0);
  });
}

export function computeModerationInboxCounts(
  items: UnifiedModerationInboxItem[]
): ModerationInboxCounts {
  const byKind: Record<ModerationQueueKind, number> = {
    opportunity: 0,
    staging: 0,
    organization: 0,
    campaign: 0,
    report: 0,
  };
  let totalActionable = 0;
  let criticalCount = 0;
  let highCount = 0;

  for (const item of items) {
    if (!item.actionable) continue;
    totalActionable++;
    byKind[item.kind]++;
    if (item.severity === 'critical') criticalCount++;
    if (item.severity === 'high') highCount++;
  }

  return {
    totalActionable,
    byKind,
    criticalCount,
    highCount,
  };
}

/**
 * Produces the 7 structured evidence review sections for an opportunity,
 * including missing field diagnostics, duplicate candidates, URL safety,
 * and genuine revision / resubmission history without inventing missing data.
 */
export function buildOpportunityEvidenceAudit(params: {
  opportunity: OpportunityRecord;
  allOpportunities: OpportunityRecord[];
  auditLogs: AdminAuditEvent[];
  linkedSubmission?: OrganizationOpportunitySubmission | null;
  linkedRawRecord?: DurableRawRecordDocument | null;
}): OpportunityEvidenceAudit {
  const {
    opportunity,
    allOpportunities,
    auditLogs,
    linkedSubmission,
    linkedRawRecord,
  } = params;

  // Use recorded eligibility fields, not an unsupported free-text summary.
  const eligibilitySummary = [
    opportunity.eligibleStages?.length ? 'Stages: ' + opportunity.eligibleStages.join(', ') : '',
    opportunity.eligibleDegrees?.length ? 'Degrees: ' + opportunity.eligibleDegrees.join(', ') : '',
    opportunity.eligibleBranches?.length ? 'Branches: ' + opportunity.eligibleBranches.join(', ') : '',
    opportunity.eligibleBatches?.length ? 'Graduation batches: ' + opportunity.eligibleBatches.join(', ') : '',
    opportunity.requiredExam && opportunity.requiredExam !== 'None' ? 'Required exam: ' + opportunity.requiredExam : '',
    opportunity.ambiguousEligibilityNote?.trim() || '',
  ].filter(Boolean).join('; ');

  const missingFields: string[] = [];
  if (!opportunity.officialUrl?.trim()) missingFields.push('Official source URL');
  if (!opportunity.applicationUrl?.trim()) missingFields.push('Direct application URL');
  if (!eligibilitySummary?.trim()) missingFields.push('Recorded eligibility criteria');
  if (!opportunity.eligibleDegrees?.length) missingFields.push('Eligible degrees');
  if (!opportunity.compensation?.trim()) missingFields.push('Compensation / stipend details');
  if (!opportunity.applicationFee?.trim()) missingFields.push('Application fee disclosure');
  if (!opportunity.deadline?.trim()) missingFields.push('Deadline');
  if (!opportunity.verificationNotes?.trim()) missingFields.push('Moderator verification evidence');

  const officialCheck = validateSafeExternalUrlForCheck(opportunity.officialUrl || '');
  const appCheck = opportunity.applicationUrl
    ? validateSafeExternalUrlForCheck(opportunity.applicationUrl)
    : { safe: false, error: 'Not provided separately (falls back to official URL).' };

  const officialHost = extractHostname(opportunity.officialUrl);
  const appHost = extractHostname(opportunity.applicationUrl);
  const sameHost = Boolean(officialHost && appHost && officialHost === appHost);

  const dupMatches = detectDuplicateOpportunities(
    {
      id: opportunity.id,
      title: opportunity.title,
      organization: opportunity.organization,
      officialUrl: opportunity.officialUrl,
    },
    allOpportunities
  ).map((dup) => ({
    id: dup.existingId,
    title: dup.existingTitle,
    organization: dup.existingOrganization,
    reason: dup.matchReason === 'exact_title_and_org'
      ? 'Matching title and organization'
      : 'Matching official URL',
    status: getCanonicalLifecycleStatus(
      allOpportunities.find((o) => o.id === dup.existingId) || opportunity
    ),
  }));

  const sections: OpportunityReviewSectionItem[] = [
    {
      id: 'eligibility',
      title: 'Eligibility & Qualifications',
      status:
        eligibilitySummary && opportunity.eligibleDegrees?.length
          ? 'verified_data'
          : 'missing',
      facts: [
        {
          label: 'Summary',
          value: eligibilitySummary || 'Not provided',
        },
        {
          label: 'Academic Stages',
          value: opportunity.eligibleStages?.join(', ') || 'Not specified',
        },
        {
          label: 'Degrees',
          value: opportunity.eligibleDegrees?.join(', ') || 'Not specified',
        },
        {
          label: 'Graduation Batches',
          value:
            opportunity.eligibleBatches?.length > 0
              ? opportunity.eligibleBatches.join(', ')
              : 'Not specified',
        },
        {
          label: 'Required Exam',
          value: opportunity.requiredExam || 'None stated',
        },
      ],
      warningNote:
        !eligibilitySummary
          ? 'Confirm eligibility rules on the official notice before approving.'
          : undefined,
    },
    {
      id: 'compensation',
      title: 'Compensation & Benefits',
      status: opportunity.compensation ? 'verified_data' : 'needs_check',
      facts: [
        {
          label: 'Compensation',
          value: opportunity.compensation || 'Not disclosed',
        },
        {
          label: 'Type',
          value: opportunity.compensationType || 'Unspecified',
        },
      ],
      warningNote: !opportunity.compensation
        ? 'Never invent stipends or salary figures; confirm whether compensation is officially listed.'
        : undefined,
    },
    {
      id: 'fees',
      title: 'Fees & Cost Disclosure',
      status: opportunity.applicationFee ? 'verified_data' : 'needs_check',
      facts: [
        {
          label: 'Application Fee',
          value: opportunity.applicationFee || 'Not specified',
        },
      ],
      warningNote: !opportunity.applicationFee
        ? 'Verify whether the official organizer charges an exam or application fee (and flag unauthorized fee collectors).'
        : undefined,
    },
    {
      id: 'deadlines',
      title: 'Opening & Deadline Dates',
      status: opportunity.deadline ? 'verified_data' : 'missing',
      facts: [
        {
          label: 'Opening Date',
          value: opportunity.openingDate || 'Not recorded',
        },
        {
          label: 'Deadline',
          value: opportunity.deadline || 'Missing',
        },
        {
          label: 'Deadline Type',
          value: opportunity.deadlineType || 'Not specified',
        },
      ],
    },
    {
      id: 'assessment',
      title: 'Assessment & Selection Dates',
      status:
        opportunity.assessmentDate || opportunity.selectionProcess
          ? 'verified_data'
          : 'needs_check',
      facts: [
        {
          label: 'Assessment Date',
          value: opportunity.assessmentDate || 'Not announced / unrecorded',
        },
        {
          label: 'Selection Process',
          value: opportunity.selectionProcess || 'Not specified',
        },
      ],
    },
    {
      id: 'links',
      title: 'Official Application & Source Links',
      status: officialCheck.safe ? 'verified_data' : 'missing',
      facts: [
        {
          label: 'Official URL',
          value: opportunity.officialUrl || 'Missing',
        },
        {
          label: 'Application URL',
          value: opportunity.applicationUrl || 'Uses official URL',
        },
        {
          label: 'Host Check',
          value: officialHost
            ? sameHost || !appHost
              ? `Domain: ${officialHost}`
              : `Official (${officialHost}) differs from apply link (${appHost})`
            : 'Invalid URL',
        },
      ],
      warningNote:
        'Important: Receiving an HTTP 200 status never establishes official authenticity. Verify domain ownership and institutional provenance manually.',
    },
    {
      id: 'authenticity',
      title: 'Source Authenticity & Provenance',
      status:
        opportunity.verificationStatus === 'officially_verified' ||
        opportunity.verificationStatus === 'verified_third_party'
          ? 'verified_data'
          : 'needs_check',
      facts: [
        {
          label: 'Source Name',
          value: opportunity.sourceName || 'Not recorded',
        },
        {
          label: 'Source Category',
          value: opportunity.sourceType || 'Not recorded',
        },
        {
          label: 'Verification Status',
          value: opportunity.verificationStatus || 'unverified',
        },
        {
          label: 'Last Verified',
          value: opportunity.lastVerifiedAt || 'Not yet verified',
        },
        {
          label: 'Recorded Evidence Notes',
          value: opportunity.verificationNotes || 'None recorded',
        },
        ...(linkedRawRecord
          ? [
              {
                label: 'Extracted Raw Snippet',
                value: linkedRawRecord.minimalSnippetText || linkedRawRecord.rawTitle,
              },
            ]
          : []),
      ],
    },
  ];

  const revisionHistory = auditLogs
    .filter((ev) => ev.targetEntityId === opportunity.id)
    .slice(0, 12)
    .map((ev) => ({
      timestamp: ev.timestamp,
      actor: `${ev.actorEmail} (${ev.actorRole})`,
      action: ev.action.replace(/_/g, ' '),
      summary: [
        ev.previousState || ev.newState
          ? `${ev.previousState || 'none'} -> ${ev.newState || 'updated'}`
          : '',
        ev.reason || '',
      ]
        .filter(Boolean)
        .join(' · '),
    }));

  const resubmissionNotes: Array<{ timestamp: string; author: string; note: string }> = [];
  if (linkedSubmission?.organizationChangeResponse?.trim()) {
    resubmissionNotes.push({
      timestamp: linkedSubmission.updatedAt || linkedSubmission.submittedAt || '',
      author: linkedSubmission.submittedByEmail || linkedSubmission.organizationName,
      note: linkedSubmission.organizationChangeResponse.trim(),
    });
  }
  if (linkedSubmission?.materialChangeSummary?.trim()) {
    resubmissionNotes.push({
      timestamp: linkedSubmission.updatedAt || linkedSubmission.submittedAt || '',
      author: linkedSubmission.submittedByEmail || linkedSubmission.organizationName,
      note: `Material change summary: ${linkedSubmission.materialChangeSummary.trim()}`,
    });
  }
  if (linkedSubmission?.notesForReviewer?.trim()) {
    resubmissionNotes.push({
      timestamp: linkedSubmission.submittedAt || '',
      author: linkedSubmission.submittedByEmail || linkedSubmission.organizationName,
      note: `Notes for reviewer: ${linkedSubmission.notesForReviewer.trim()}`,
    });
  }

  return {
    sections,
    missingFields,
    duplicateCandidates: dupMatches,
    urlSafety: {
      officialSafe: officialCheck.safe,
      officialError: officialCheck.error,
      applicationSafe: appCheck.safe,
      applicationError: appCheck.error,
      sameHost,
    },
    revisionHistory,
    resubmissionNotes,
  };
}

/**
 * Evaluates an organization's authoritative evidence requirements, official domain
 * alignment, representative authority fields, and private document storage state.
 */
export function evaluateOrganizationVerificationEvidence(
  org: OrganizationAccount,
  auditLogs: AdminAuditEvent[] = []
): OrganizationVerificationEvidenceAudit {
  const requirementSpec =
    ORG_TYPE_VERIFICATION_REQUIREMENTS[org.organizationType] ||
    ORG_TYPE_VERIFICATION_REQUIREMENTS.Company;

  const websiteCheck = validateSafeExternalUrlForCheck(org.officialWebsite || '');
  const websiteHost = extractHostname(org.officialWebsite);
  const contactEmailDomain = extractEmailDomain(org.officialContactEmail);
  const representativeEmailDomain = extractEmailDomain(org.representativeWorkEmail);
  const contactDomainAligned = domainsAlign(websiteHost, contactEmailDomain);
  const representativeDomainAligned = domainsAlign(websiteHost, representativeEmailDomain);

  const registrationProvided = Boolean(org.registrationIdentifier?.trim());
  const authorityProofProvided = Boolean(
    org.representativeName?.trim() &&
      org.representativeDesignation?.trim() &&
      org.representativeWorkEmail?.trim() &&
      org.authorityProofSummary?.trim()
  );
  const supportingReferencesProvided = Boolean(org.supportingReferences?.trim());

  const gaps: string[] = [];
  if (!websiteCheck.safe) gaps.push('Official website URL is missing or fails safety checks.');
  if (requirementSpec.registrationRequired && !registrationProvided) {
    gaps.push(`Missing required ${requirementSpec.registrationLabel}.`);
  }
  if (!authorityProofProvided) {
    gaps.push(`Incomplete representative authority details (${requirementSpec.authorityProofLabel}).`);
  }
  if (!contactDomainAligned) {
    gaps.push('Official contact email domain does not match the official website domain.');
  }
  if (!representativeDomainAligned) {
    gaps.push('Representative work email domain does not match the official website domain.');
  }
  if (!supportingReferencesProvided) {
    gaps.push('No supporting reference URLs or official citations provided.');
  }

  const recordedDecisionHistory = auditLogs
    .filter((ev) => ev.targetEntityId === org.id && ev.targetEntityType === 'organization')
    .slice(0, 12)
    .map((ev) => ({
      timestamp: ev.timestamp,
      actor: `${ev.actorEmail} (${ev.actorRole})`,
      action: ev.action.replace(/_/g, ' '),
      stateTransition: `${ev.previousState || 'unknown'} -> ${ev.newState || 'updated'}`,
      reason: ev.reason || 'No note recorded',
    }));

  return {
    requirementSpec,
    websiteUrlSafe: websiteCheck.safe,
    websiteHost,
    contactEmailDomain,
    representativeEmailDomain,
    contactDomainAligned,
    representativeDomainAligned,
    registrationProvided,
    authorityProofProvided,
    supportingReferencesProvided,
    privateDocumentCapability: 'unavailable_by_design',
    privateDocumentCapabilityNote:
      'Private verification document file storage is currently disabled pending durable tenant-bound encrypted storage. Verify official domain, registration reference, and representative authority directly; never request private files over public links.',
    gaps,
    recordedDecisionHistory,
  };
}
