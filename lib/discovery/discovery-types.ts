import {
  OpportunityRecord,
  OpportunityCategory,
  AcademicStage,
  WorkMode,
  EligibilityAssessment,
  TrackedApplication,
} from '@/lib/opportunities-data';

export type EducationLevelFilter =
  | 'All'
  | 'Undergraduate'
  | 'Postgraduate'
  | 'Recent graduate'
  | 'Doctoral / PhD';

export type BranchFilter =
  | 'All'
  | 'Computer Science & IT'
  | 'Electronics & Electrical'
  | 'Mechanical, Aerospace & Civil'
  | 'All STEM & Science'
  | 'Open to All Disciplines';

export type DeadlineWindowFilter =
  | 'All'
  | 'within_24h'
  | 'within_7d'
  | 'within_30d'
  | 'closing_later'
  | 'rolling'
  | 'unknown'
  | 'closed_expired';

export type CompensationCategoryFilter =
  | 'All'
  | 'paid'
  | 'scholarships_funded'
  | 'prize_pool'
  | 'unpaid_academic'
  | 'unknown';

export type SourceVerificationFilter =
  | 'All'
  | 'official_only'
  | 'verified_all'
  | 'needs_review'
  | 'stale_warning';

export type EligibilityFilterMode =
  | 'All'
  | 'likely_eligible'
  | 'needs_checking'
  | 'not_eligible';

export type CategoryPillarId =
  | 'all'
  | 'career_experience'
  | 'financial_aid'
  | 'academic_research'
  | 'competitions_challenges'
  | 'government_exams';

export type DiscoverySortOption =
  | 'relevance'
  | 'deadline_soonest'
  | 'newest_discovered'
  | 'recently_verified'
  | 'stipend_high_to_low';

export interface DiscoveryFilterState {
  query: string;
  category: OpportunityCategory | 'All';
  categoryPillar: CategoryPillarId;
  educationLevel: EducationLevelFilter;
  academicStage: AcademicStage | 'All';
  graduationYear: number | 'All';
  branch: BranchFilter;
  deadlineWindow: DeadlineWindowFilter;
  workMode: WorkMode | 'All';
  locationQuery: string;
  compensationFilter: CompensationCategoryFilter;
  minStipendInr: number | null;
  sourceVerificationFilter: SourceVerificationFilter;
  eligibilityFilter: EligibilityFilterMode;
  skillFilter: string;
  organizationFilter: string;
  onlyNewlyDiscovered: boolean;
  onlySaved?: boolean;
  includeExpired: boolean;
  includeDemoData: boolean;
  personalizationEnabled: boolean;
}

export interface SearchMatchResult {
  matched: boolean;
  score: number;
  matchedFields: string[];
  matchReasons: string[];
  eligibilityScoreBoost: number;
  urgencyScoreBoost: number;
}

export interface EvaluatedDiscoveryItem {
  opp: OpportunityRecord;
  eligibility: EligibilityAssessment;
  deadlineMetrics: {
    daysRemaining: number | null;
    label: string;
    isClosingSoon: boolean;
    isExpired: boolean;
  };
  savedRecord?: TrackedApplication;
  searchMatch: SearchMatchResult;
  parsedMonthlyStipendInr: number | null;
  isUnknownDeadline: boolean;
  isRollingDeadline: boolean;
  isStaleWarning: boolean;
  inferredEducationLevels: EducationLevelFilter[];
  inferredBranches: BranchFilter[];
  recommendationScore?: number;
  recommendationBand?: 'Strong Match' | 'Relevant Fit' | 'General Track';
  matchingReasons?: string[];
  mismatchReasons?: string[];
  missingInformationReasons?: string[];
  canonicalOutcome?: 'eligible' | 'potential_mismatch' | 'more_information_needed' | 'not_evaluated';
}

export interface SearchSuggestionItem {
  id: string;
  type:
    | 'opportunity'
    | 'organization'
    | 'category'
    | 'skill'
    | 'exam'
    | 'degree'
    | 'program'
    | 'acronym';
  label: string;
  sublabel: string;
  queryValue: string;
  category?: OpportunityCategory;
  opportunityId?: string;
}

export interface ActiveFilterChipDescriptor {
  key: string;
  groupLabel: string;
  valueLabel: string;
  onRemoveKey: keyof DiscoveryFilterState;
}

export interface CategoryPillarConfig {
  id: CategoryPillarId;
  title: string;
  shortTitle: string;
  description: string;
  categories: OpportunityCategory[];
}

export interface CategoryDiscoveryConfig {
  category: OpportunityCategory;
  pillarId: CategoryPillarId;
  heading: string;
  shortDescription: string;
  defaultSort: DiscoverySortOption;
  relatedCategories: OpportunityCategory[];
  emptyStateGuidance: string;
}

export interface QuickDiscoveryShortcut {
  id: string;
  label: string;
  description: string;
  apply: (current: DiscoveryFilterState) => {
    filters: DiscoveryFilterState;
    sort?: DiscoverySortOption;
  };
  isActive: (current: DiscoveryFilterState, currentSort: DiscoverySortOption) => boolean;
}

export interface DiscoveryAnalyticsEvent {
  id: string;
  eventType:
    | 'search_submitted'
    | 'filter_applied'
    | 'filter_removed'
    | 'filters_cleared'
    | 'sort_changed'
    | 'shortcut_selected'
    | 'category_selected'
    | 'opportunity_details_opened'
    | 'opportunity_saved'
    | 'official_apply_clicked'
    | 'empty_result_shown';
  timestamp: string;
  summary: string;
  metadata: Record<string, string | number | boolean | null>;
}
