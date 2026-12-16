import {
  OpportunityCategory,
  AcademicStage,
  WorkMode,
  DeadlineType,
  SourceCategory,
  OpportunityRecord,
} from '@/lib/opportunities-data';

export type RegistrySourceType =
  | 'Official organization'
  | 'Government portal'
  | 'University / Research institute'
  | 'Recognized program organizer'
  | 'Third-party aggregator'
  | 'Community submission channel';

export type SourceTrustClassification =
  | 'Official primary authority'
  | 'Officially verified partner'
  | 'Secondary aggregator (Requires primary link verification)'
  | 'Community untrusted (Mandatory manual verification)';

export type IngestionMethod =
  | 'Official API'
  | 'Permitted RSS / Atom feed'
  | 'Public sitemap discovery'
  | 'Permitted public page extraction'
  | 'Manual / Curator-assisted entry';

export type SourceHealthStatus =
  | 'active_healthy'
  | 'degraded_warning'
  | 'paused'
  | 'failing_backoff'
  | 'never_checked';

export type ExecutionModeLabel =
  | 'server_api_live_check'
  | 'deterministic_fixture_demo'
  | 'manual_curator_entry'
  | 'scheduler_external_cron_required';

export interface RegisteredSource {
  id: string; // Stable source ID e.g. src-isro-nrsc-official
  name: string;
  organization: string;
  canonicalUrl: string;
  sourceCategory: SourceCategory;
  sourceType: RegistrySourceType;
  trustClassification: SourceTrustClassification;
  supportedCategories: OpportunityCategory[];
  geographicCoverage: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  ingestionMethod: IngestionMethod;
  extractionCapabilities: string[];
  pollingFrequencyHours: number;
  freshnessThresholdHours: number;
  lastAttemptedCheck: string | null;
  lastSuccessfulCheck: string | null;
  lastContentChangeDetected: string | null;
  lastVerifiedTimestamp: string | null;
  status: SourceHealthStatus;
  consecutiveFailures: number;
  lastFailureReason: string | null;
  assignedReviewer: string;
  accessConstraintsNotes: string;
  robotsTxtCompliant: boolean;
  isSampleConfiguration: boolean; // True unless verified live via HTTP check
  linkedOpportunityIds: string[];
}

export type RecurrenceCycleStatus =
  | 'Confirmed active cycle'
  | 'Announced future cycle'
  | 'Historical cycle'
  | 'Estimated future preparation window'
  | 'Not recurring / Single cycle';

export type DeadlineConfidenceStatus =
  | 'Confirmed fixed date (IST)'
  | 'Rolling applications'
  | 'Ambiguous / Tentative (Requires manual review)'
  | 'Missing / Unknown (Requires manual review)'
  | 'Already closed / Expired';

export interface EvidenceSnippet {
  field: string;
  rawText: string;
  selectorOrLocation: string;
  capturedAt: string;
}

export interface RawExtractionPayload {
  extractionId: string;
  sourceId: string;
  sourceUrl: string;
  extractedAt: string;
  executionMode: ExecutionModeLabel;
  rawTitle?: string;
  rawOrganization?: string;
  rawCategoryHint?: string;
  rawDescription?: string;
  rawDetailUrl?: string;
  rawApplicationUrl?: string;
  rawOpeningDate?: string;
  rawDeadlineText?: string;
  rawAssessmentDate?: string;
  rawApplicationFeeText?: string;
  rawEligibilityText?: string;
  rawGeographicText?: string;
  rawEducationText?: string;
  rawBranchText?: string;
  rawSkillsText?: string;
  rawCompensationText?: string;
  rawDocumentsText?: string;
  rawSelectionProcessText?: string;
  rawDurationText?: string;
  rawRecurrenceHint?: string;
  evidenceSnippets: EvidenceSnippet[];
  extractionConfidence: 'High' | 'Medium' | 'Low';
  isDemoFixture?: boolean;
}

export type OpportunityLifecycleState =
  | 'discovered'
  | 'extracted'
  | 'needs_review'
  | 'verified'
  | 'published'
  | 'changes_detected'
  | 'temporarily_unavailable'
  | 'closed'
  | 'expired'
  | 'rejected'
  | 'archived';

export type OpportunityTrustStatus =
  | 'Official source — Officially verified'
  | 'Official source — Needs field review'
  | 'Third-party source — Verified against primary portal'
  | 'Third-party source — Needs primary URL verification'
  | 'Community submitted — Unverified';

export interface NormalizedOpportunityCandidate {
  id: string;
  slug: string;
  extractionId: string;
  sourceId: string;
  sourceName: string;
  sourceType: SourceCategory;
  trustStatus: OpportunityTrustStatus;
  lifecycleState: OpportunityLifecycleState;
  isDemoData: boolean;

  // Preserve Raw vs Normalized side-by-side
  rawPayload: RawExtractionPayload;

  // Normalized values
  title: string;
  normalizedTitleKey: string;
  organization: string;
  normalizedOrgKey: string;
  category: OpportunityCategory;
  classification: string;
  summary: string;
  location: string;
  workMode: WorkMode;
  compensation: string;
  compensationType: OpportunityRecord['compensationType'];
  openingDate: string | null;
  assessmentDate?: string;
  applicationFee?: string;
  deadline: string; // 'YYYY-MM-DD' or 'Rolling' or 'Unknown (Needs Review)'
  deadlineExactAt?: string;
  deadlineType: DeadlineType;
  availabilityStatus?: OpportunityRecord['availabilityStatus'];
  deadlineConfidence: DeadlineConfidenceStatus;
  rawDeadlinePreserved: string;
  timezonePolicy: 'Asia/Kolkata (IST, UTC+05:30)';
  recurrenceCycle: RecurrenceCycleStatus;

  eligibleStages: AcademicStage[];
  eligibleDegrees: string[];
  eligibleBatches: number[];
  minExperienceMonths?: number;
  maxExperienceMonths: number | null;
  experienceRequirementStatus?: OpportunityRecord['experienceRequirementStatus'];
  unknownEligibilityFields?: string[];
  enrichmentStatus?: 'complete' | 'incomplete_title_summary_only';
  requiredSkills: string[];
  requiredExam: string;
  requiredDocuments: string[];
  selectionProcess: string;

  officialDetailUrl: string;
  officialApplicationUrl: string;
  canonicalUrl: string;
  alternateSources: {
    sourceId: string;
    sourceName: string;
    sourceUrl: string;
    sourceType: SourceCategory;
    discoveredAt: string;
  }[];

  fieldsRequiringReview: string[];
  validationErrors: string[];
  firstDiscoveredAt: string;
  lastCheckedAt: string;
  lastVerifiedAt: string | null;
  verifiedBy: string | null;
  verificationNotes: string;
  revisionHistory: {
    revision: number;
    timestamp: string;
    actor: string;
    summary: string;
  }[];
}

export type DuplicateRecommendedAction =
  | 'merge_review'
  | 'link_alternate_source'
  | 'keep_separate';

export interface DuplicateCandidateMatch {
  id: string;
  newCandidateId: string;
  newCandidateTitle: string;
  newCandidateOrg: string;
  newCandidateSource: string;
  existingOpportunityId: string;
  existingOpportunityTitle: string;
  existingOpportunityOrg: string;
  existingOpportunitySource: string;
  score: number; // 0 to 100 deterministic score
  classification: 'Exact / Canonical URL Match' | 'Likely Cycle & Title Match' | 'Low-Confidence Partial Overlap';
  reasons: string[];
  signalBreakdown: {
    canonicalUrlMatch: boolean;
    applicationUrlMatch: boolean;
    organizationMatch: boolean;
    titleSimilarity: number; // 0..1
    batchOrCycleOverlap: boolean;
    categoryMatch: boolean;
  };
  fieldConflicts: {
    field: string;
    existingValue: string;
    existingVerified: boolean;
    newValue: string;
    newSource: string;
  }[];
  recommendedAction: DuplicateRecommendedAction;
  status: 'pending_review' | 'merged' | 'linked_alternate' | 'rejected_false_positive';
  resolvedBy?: string;
  resolvedAt?: string;
  resolutionNotes?: string;
  isDemoData?: boolean;
}

export type ChangeSeverity = 'Critical' | 'Important' | 'Informational';

export type ChangeCategory =
  | 'Application deadline'
  | 'Application URL'
  | 'Opening date'
  | 'Eligibility criteria'
  | 'Education / Batch requirements'
  | 'Salary, stipend, or funding'
  | 'Required documents'
  | 'Application status (Closed/Withdrawn)'
  | 'Description or metadata';

export interface SourceChangeDiff {
  id: string;
  opportunityId: string;
  opportunityTitle: string;
  organization: string;
  sourceId: string;
  sourceUrl: string;
  detectedAt: string;
  changeCategory: ChangeCategory;
  fieldChanged: keyof OpportunityRecord | string;
  previousValue: string;
  newValue: string;
  severity: ChangeSeverity;
  evidenceSnippet: string;
  reviewStatus: 'pending_review' | 'approved_published' | 'rejected_discarded';
  reviewerId?: string;
  reviewedAt?: string;
  reviewerReason?: string;
  isDemoData?: boolean;
}

export type QueueItemReasonType =
  | 'Newly discovered opportunity'
  | 'Incomplete extraction / Missing deadline'
  | 'Low-confidence fields'
  | 'Duplicate candidate detected'
  | 'Material deadline or URL change'
  | 'Broken or redirected link'
  | 'Expired opportunity awaiting closure'
  | 'User-reported inaccuracy'
  | 'Suspicious listing';

export interface VerificationQueueItem {
  id: string;
  targetOpportunityId: string;
  candidateId?: string;
  duplicateMatchId?: string;
  changeDiffId?: string;
  issueReportId?: string;
  title: string;
  organization: string;
  category: OpportunityCategory;
  sourceClassification: SourceCategory;
  sourceName: string;
  officialSourceUrl: string;
  officialApplicationUrl: string;
  lastVerifiedTimestamp: string | null;
  deadline: string;
  deadlineConfidence: DeadlineConfidenceStatus;
  eligibilitySummary: string;
  queueReason: QueueItemReasonType;
  severity: ChangeSeverity;
  missingOrUncertainFields: string[];
  evidenceSummary: string;
  suggestedActions: string[];
  status: 'pending' | 'verified_published' | 'rejected' | 'merged' | 'closed_expired' | 'escalated' | 'info_requested';
  createdAt: string;
  updatedAt: string;
  reviewerDecisionNotes?: string;
  reviewedBy?: string;
  isDemoData?: boolean;
}

export interface IngestionRunRecord {
  runId: string;
  sourceId: string;
  sourceName: string;
  triggerType: 'manual_admin' | 'controlled_demo_fixture' | 'server_http_probe' | 'scheduled_adapter';
  executionMode: ExecutionModeLabel;
  idempotencyKey: string;
  startedAt: string;
  completedAt: string;
  finalStatus: 'succeeded' | 'partial_success' | 'failed' | 'blocked_concurrent_lock';
  recordsDiscovered: number;
  recordsNormalized: number;
  recordsRejected: number;
  duplicateCandidatesCount: number;
  recordsRequiringReview: number;
  changesDetectedCount: number;
  errorCount: number;
  errorSummary: string | null;
  isDemoData: boolean;
}

export interface GovernanceAuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorEmail: string;
  actorRole: 'Authenticated Admin' | 'Demo Reviewer (Local Session)' | 'System Pipeline';
  actionType:
    | 'SOURCE_REGISTERED'
    | 'SOURCE_STATUS_CHANGED'
    | 'MANUAL_CHECK_RUN'
    | 'RECORD_EXTRACTED'
    | 'DUPLICATE_MERGED'
    | 'DUPLICATE_FALSE_POSITIVE'
    | 'CHANGE_DIFF_APPROVED'
    | 'CHANGE_DIFF_REJECTED'
    | 'OPPORTUNITY_VERIFIED_PUBLISHED'
    | 'OPPORTUNITY_REJECTED'
    | 'OPPORTUNITY_MARKED_EXPIRED'
    | 'FIELD_MANUAL_OVERRIDE'
    | 'USER_REPORT_RESOLVED'
    | 'DEMO_WORKFLOW_STEP'
    | 'DEMO_WORKFLOW_RESET';
  targetId: string;
  targetTitle: string;
  reason: string;
  changeSummary: string;
  isDemoData: boolean;
}

export interface FreshnessPolicy {
  id: string;
  policyName: string;
  appliesTo: string;
  targetCheckIntervalHours: number;
  staleWarningThresholdHours: number;
  consecutiveFailureBackoffThreshold: number;
  rationale: string;
}
