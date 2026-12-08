import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  EligibilityAssessment,
  OpportunityCategory,
} from '@/lib/opportunities-data';

export type DetailResolutionStatus =
  | 'available'
  | 'not_found'
  | 'unpublished'
  | 'demo_excluded';

export interface ResolvedOpportunityDetail {
  status: DetailResolutionStatus;
  requestedId: string;
  opp: OpportunityRecord | null;
  message: string;
}

export type DeadlineCertaintyKind =
  | 'confirmed'
  | 'tentative'
  | 'rolling'
  | 'unknown'
  | 'closed_expired';

export interface DetailedDeadlineStatus {
  kind: DeadlineCertaintyKind;
  headline: string;
  sublabel: string;
  openingDateLabel: string;
  deadlineDateLabel: string;
  daysRemaining: number | null;
  isClosingSoon: boolean;
  isExpiredOrClosed: boolean;
  canApply: boolean;
  warningBanner: string | null;
}

export type RequirementMatchOutcome =
  | 'matches'
  | 'needs_confirmation'
  | 'conflicts'
  | 'not_specified_in_profile'
  | 'unknown_in_source';

export type RequirementEvidenceBasis =
  | 'Explicitly stated by source'
  | 'Normalized from source'
  | 'Inferred — verify on official notice'
  | 'Needs human review';

import {
  PassportEligibilityState,
} from '@/lib/opportunities-data';

export type PassportEditableFieldKey =
  | 'academicStage'
  | 'graduationYear'
  | 'degree'
  | 'branch'
  | 'academicScore'
  | 'skills'
  | 'qualifiedExams'
  | 'experienceMonths'
  | 'preferences';

export interface EligibilityRequirementRow {
  id: string;
  requirementLabel: string;
  opportunityRequirementText: string;
  userProfileText: string;
  outcome: RequirementMatchOutcome;
  outcomeLabel: string;
  explanation: string;
  evidenceBasis: RequirementEvidenceBasis;
  evidenceExcerpt: string;
  missingProfileAction?: {
    label: string;
    fieldKey: PassportEditableFieldKey;
  };
}

export interface ConciseEligibilitySummaryBullet {
  id: string;
  text: string;
  outcome: RequirementMatchOutcome;
  fieldKey?: PassportEditableFieldKey;
  actionLabel?: string;
}

import type {
  CanonicalEligibilityOutcome,
  ExplainableRequirementEvaluation,
} from '@/lib/passport/eligibility-recommendation-engine';

export interface ComprehensiveEligibilityBreakdown {
  overallStatus: EligibilityAssessment['status'] | 'Complete your profile to check eligibility';
  passportState: PassportEligibilityState;
  canonicalOutcome?: CanonicalEligibilityOutcome;
  plainHeading: string;
  plainSummary: string;
  isProfileIncomplete: boolean;
  missingProfileFields: string[];
  conciseSummaryBullets: ConciseEligibilitySummaryBullet[];
  rows: EligibilityRequirementRow[];
  explainableEvaluations?: ExplainableRequirementEvaluation[];
  relevanceScore?: number;
  relevanceBand?: 'Strong Match' | 'Relevant Fit' | 'General Track';
  matchingReasons?: string[];
  mismatchReasons?: string[];
  missingInformationReasons?: string[];
  disclaimer: string;
}

export type PrimaryActionKind =
  | 'apply_official'
  | 'register_official'
  | 'view_notification'
  | 'missing_url_disabled'
  | 'closed_opportunity';

export interface PrimaryActionResolution {
  kind: PrimaryActionKind;
  label: string;
  targetUrl: string | null;
  secondaryNotificationUrl: string | null;
  disabled: boolean;
  helperText: string;
  externalDomain: string | null;
}

export interface BenefitsOverviewResolution {
  hasMonetaryBenefit: boolean;
  monetaryHeadline: string;
  compensationTypeLabel: string;
  isCompensationUnspecified: boolean;
  workArrangementSummary: string;
  nonMonetaryHighlights: string[];
}

export interface ApplicationStepItem {
  stepNumber: number;
  title: string;
  description: string;
  sourceBasis: 'source_specific' | 'general_guidance';
}

export type DocumentReadinessStatus =
  | 'not_started'
  | 'in_progress'
  | 'ready'
  | 'not_applicable';

export interface DocumentChecklistItem {
  id: string;
  name: string;
  requirementLevel: 'Required' | 'Conditionally required' | 'Recommended';
  evidenceSource: string;
  preparationGuidance: string;
  status: DocumentReadinessStatus;
  personalNote: string;
}

export interface DocumentChecklistStateMap {
  [opportunityId: string]: {
    [docId: string]: {
      status: DocumentReadinessStatus;
      personalNote: string;
      updatedAt: string;
    };
  };
}

export interface TrustAndVerificationSummary {
  plainTrustLabel:
    | 'Official source'
    | 'Verified against an official source'
    | 'Third-party listing'
    | 'Community submitted'
    | 'Needs verification'
    | 'Information may be outdated'
    | 'Important changes awaiting confirmation';
  trustTone: 'emerald' | 'teal' | 'amber' | 'red' | 'slate';
  trustExplanation: string;
  sourceOrganization: string;
  sourceClassification: string;
  officialDetailUrl: string | null;
  officialApplicationUrl: string | null;
  urlsAreDistinct: boolean;
  lastCheckedLabel: string;
  lastVerifiedLabel: string;
  isStale: boolean;
  staleExplanation: string | null;
  isTemporarilyUnavailable: boolean;
  unavailableExplanation: string | null;
  materialChangeNotice: {
    summary: string;
    detectedAt: string;
    severity: 'Critical' | 'Important' | 'Informational';
  } | null;
  alternateSources: {
    sourceId: string;
    sourceName: string;
    sourceUrl: string;
    sourceType: string;
    discoveredAt: string;
  }[];
  uncertainFields: string[];
  trustIndicators?: Array<{
    slug: string;
    label: string;
    tone: 'emerald' | 'teal' | 'amber' | 'slate';
    meaning: string;
  }>;
}

export interface ScoredRelatedOpportunity {
  opp: OpportunityRecord;
  eligibility: EligibilityAssessment;
  deadlineMetrics: {
    daysRemaining: number | null;
    label: string;
    isClosingSoon: boolean;
    isExpired: boolean;
  };
  savedRecord?: TrackedApplication;
  similarityScore: number;
  similarityReasons: string[];
}

export interface RelatedOpportunitiesResult {
  items: ScoredRelatedOpportunity[];
  fallbackCategories: OpportunityCategory[];
}
