'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  Search,
  Filter,
  X,
  RotateCcw,
  EyeOff,
  SlidersHorizontal,
  ArrowUpDown,
  Plus,
  ChevronDown,
  Sparkles,
  UserCheck,
  Briefcase,
  Award,
  FlaskConical,
  Code2,
  Landmark,
  Layers,
  CheckCircle2,
  Bookmark,
} from 'lucide-react';
import {
  OpportunityRecord,
  StudentProfile,
  OpportunityCategory,
  OPPORTUNITY_CATEGORIES,
  AcademicStage,
  ACADEMIC_STAGES,
  WorkMode,
  ApplicationStage,
  TrackedApplication,
} from '@/lib/opportunities-data';
import {
  DiscoveryFilterState,
  DiscoverySortOption,
  CategoryPillarId,
  EducationLevelFilter,
  BranchFilter,
  DeadlineWindowFilter,
  CompensationCategoryFilter,
  SourceVerificationFilter,
  EligibilityFilterMode,
} from '@/lib/discovery/discovery-types';
import { CATEGORY_PILLARS } from '@/lib/discovery/category-config';
import {
  DEFAULT_DISCOVERY_FILTERS,
  evaluateDiscoveryCatalog,
  applyDiscoveryFilters,
  getActiveFilterChips,
  removeSingleDiscoveryFilter,
  clearAllDiscoveryFilters,
  serializeDiscoveryStateToSearchParams,
  parseDiscoveryStateFromSearchParams,
} from '@/lib/discovery/filters';
import { generateSearchSuggestions } from '@/lib/discovery/search';
import { sortDiscoveryItems } from '@/lib/discovery/sorting';
import { buildUnifiedOpportunityRecommendations } from '@/lib/passport/eligibility-recommendation-engine';
import {
  Button,
  OpportunityCard,
  OpportunityCardSkeleton,
  AccessibleModal,
  SelectInput,
  ToggleSwitch,
  InlineAlert,
} from '@/components/ui/design-system';

const STORAGE_KEYS = {
  SAVED_SEARCHES: 'maukaloop_v3_saved_searches',
  HIDDEN_OPPS: 'maukaloop_v3_hidden_opps',
  REPORTED_OPPS: 'maukaloop_v3_reported_opps',
};

interface SavedDiscoveryPreset {
  id: string;
  name: string;
  createdAt: string;
  filters: DiscoveryFilterState;
  sortBy: DiscoverySortOption;
}

const PILLAR_ICONS: Record<
  Exclude<CategoryPillarId, 'all'>,
  React.ComponentType<{ className?: string }>
> = {
  career_experience: Briefcase,
  financial_aid: Award,
  academic_research: FlaskConical,
  competitions_challenges: Code2,
  government_exams: Landmark,
};

export interface OpportunityDiscoveryWorkspaceProps {
  opportunities: OpportunityRecord[];
  isCatalogueLoading?: boolean;
  catalogueError?: string | null;
  profile: StudentProfile;
  applications: TrackedApplication[];
  isProfileIncomplete: boolean;
  onEditPassport: () => void;
  getAppStage: (oppId: string) => ApplicationStage | undefined;
  onUpdateStage: (oppId: string, stage: ApplicationStage | 'Remove') => void;
  onInspectOpportunity: (oppId: string) => void;
  onOpenSubmitModal: () => void;
  initialPillarFilter?: CategoryPillarId;
  onConsumedInitialPillar?: () => void;
  initialSearchQuery?: string;
  onConsumedInitialSearchQuery?: () => void;
  initialOnlySaved?: boolean;
  initialSortBy?: DiscoverySortOption;
  onConsumedInitialRadarOptions?: () => void;
}

export function OpportunityDiscoveryWorkspace({
  opportunities,
  isCatalogueLoading = false,
  catalogueError = null,
  profile,
  applications,
  isProfileIncomplete,
  onEditPassport,
  getAppStage,
  onUpdateStage,
  onInspectOpportunity,
  onOpenSubmitModal,
  initialPillarFilter,
  onConsumedInitialPillar,
  initialSearchQuery,
  onConsumedInitialSearchQuery,
  initialOnlySaved,
  initialSortBy,
  onConsumedInitialRadarOptions,
}: OpportunityDiscoveryWorkspaceProps) {
  // ---------------------------------------------------------------------------
  // 1. FILTER & URL STATE INITIALIZATION
  // ---------------------------------------------------------------------------
  const [filters, setFilters] = useState<DiscoveryFilterState>(
    DEFAULT_DISCOVERY_FILTERS
  );
  const [sortBy, setSortBy] = useState<DiscoverySortOption>('relevance');
  const [searchInput, setSearchInput] = useState<string>('');
  const [hasInitializedUrl, setHasInitializedUrl] = useState(false);

  const [openFilterSections, setOpenFilterSections] = useState<{
    academic: boolean;
    attributes: boolean;
    trust: boolean;
  }>({
    academic: true,
    attributes: true,
    trust: false,
  });

  // Apply initialPillarFilter when navigated from Homepage Category Pillar Grid
  useEffect(() => {
    if (initialPillarFilter && initialPillarFilter !== 'all') {
      queueMicrotask(() => {
        setFilters((prev) => ({
          ...prev,
          categoryPillar: initialPillarFilter,
          category: 'All',
        }));
        onConsumedInitialPillar?.();
      });
    }
  }, [initialPillarFilter, onConsumedInitialPillar]);

  // Apply initialSearchQuery when navigated from Homepage Search
  useEffect(() => {
    if (initialSearchQuery !== undefined) {
      queueMicrotask(() => {
        setSearchInput(initialSearchQuery);
        setFilters((prev) => ({
          ...prev,
          query: initialSearchQuery,
        }));
        onConsumedInitialSearchQuery?.();
      });
    }
  }, [initialSearchQuery, onConsumedInitialSearchQuery]);

  // Apply initialOnlySaved / initialSortBy when navigated from Student Dashboard
  useEffect(() => {
    if (initialOnlySaved !== undefined || initialSortBy !== undefined) {
      queueMicrotask(() => {
        if (initialOnlySaved !== undefined) {
          setFilters((prev) => ({
            ...prev,
            onlySaved: initialOnlySaved,
          }));
        }
        if (initialSortBy !== undefined) {
          setSortBy(initialSortBy);
        }
        onConsumedInitialRadarOptions?.();
      });
    }
  }, [initialOnlySaved, initialSortBy, onConsumedInitialRadarOptions]);

  // Hydrate URL search params on client mount
  useEffect(() => {
    if (hasInitializedUrl || typeof window === 'undefined') return;
    const parsed = parseDiscoveryStateFromSearchParams(window.location.search);
    queueMicrotask(() => {
      if (initialPillarFilter && initialPillarFilter !== 'all') {
        parsed.filters.categoryPillar = initialPillarFilter;
      }
      if (initialSearchQuery !== undefined) {
        parsed.filters.query = initialSearchQuery;
      }
      setFilters(parsed.filters);
      setSortBy(parsed.sortBy);
      setSearchInput(parsed.filters.query);
      setHasInitializedUrl(true);
    });
  }, [hasInitializedUrl, initialPillarFilter, initialSearchQuery]);

  // Debounce searchInput -> filters.query (180ms)
  useEffect(() => {
    const handle = setTimeout(() => {
      setFilters((prev) => {
        if (prev.query === searchInput) return prev;
        return { ...prev, query: searchInput };
      });
    }, 180);
    return () => clearTimeout(handle);
  }, [searchInput]);

  // Sync filters -> URL query string without triggering Next.js full reload
  useEffect(() => {
    if (!hasInitializedUrl || typeof window === 'undefined') return;
    const currentParams = new URLSearchParams(window.location.search);
    const currentOppId = currentParams.get('opp');
    const qs = serializeDiscoveryStateToSearchParams(
      filters,
      sortBy,
      currentOppId
    );
    const newUrl = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    window.history.replaceState(null, '', newUrl);
  }, [filters, sortBy, hasInitializedUrl]);

  // Listen to browser Back/Forward navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const parsed = parseDiscoveryStateFromSearchParams(
        window.location.search
      );
      setFilters(parsed.filters);
      setSortBy(parsed.sortBy);
      setSearchInput(parsed.filters.query);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // ---------------------------------------------------------------------------
  // 2. USER PREFERENCES & LOCAL STORAGE
  // ---------------------------------------------------------------------------
  const [savedSearches, setSavedSearches] = useState<SavedDiscoveryPreset[]>([]);
  const [hiddenOpportunityIds, setHiddenOpportunityIds] = useState<string[]>(
    []
  );
  const [reportedOpportunityIds, setReportedOpportunityIds] = useState<
    Record<string, string>
  >({});
  const [hasLoadedStorage, setHasLoadedStorage] = useState(false);

  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [mobileDraftFilters, setMobileDraftFilters] =
    useState<DiscoveryFilterState>(filters);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] =
    useState<number>(-1);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [showSavePresetInput, setShowSavePresetInput] = useState(false);
  const [showDiagnosticsDrawer, setShowDiagnosticsDrawer] = useState(false);
  const [visibleCount, setVisibleCount] = useState<number>(12);
  const [toastFeedback, setToastFeedback] = useState<string | null>(null);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const rawSaved = localStorage.getItem(STORAGE_KEYS.SAVED_SEARCHES);
      const rawHidden = localStorage.getItem(STORAGE_KEYS.HIDDEN_OPPS);
      const rawReported = localStorage.getItem(STORAGE_KEYS.REPORTED_OPPS);

      queueMicrotask(() => {
        if (rawSaved) setSavedSearches(JSON.parse(rawSaved));
        if (rawHidden) setHiddenOpportunityIds(JSON.parse(rawHidden));
        if (rawReported) setReportedOpportunityIds(JSON.parse(rawReported));
        setHasLoadedStorage(true);
      });
    } catch (e) {
      console.error('Failed to load discovery preferences:', e);
      queueMicrotask(() => setHasLoadedStorage(true));
    }
  }, []);

  useEffect(() => {
    if (!hasLoadedStorage || typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        STORAGE_KEYS.SAVED_SEARCHES,
        JSON.stringify(savedSearches)
      );
      localStorage.setItem(
        STORAGE_KEYS.HIDDEN_OPPS,
        JSON.stringify(hiddenOpportunityIds)
      );
      localStorage.setItem(
        STORAGE_KEYS.REPORTED_OPPS,
        JSON.stringify(reportedOpportunityIds)
      );
    } catch (e) {
      console.error('Failed to persist discovery preferences:', e);
    }
  }, [
    savedSearches,
    hiddenOpportunityIds,
    reportedOpportunityIds,
    hasLoadedStorage,
  ]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ---------------------------------------------------------------------------
  // 3. EXECUTE DISCOVERY PIPELINE
  // ---------------------------------------------------------------------------
  const evaluatedCatalog = useMemo(
    () =>
      evaluateDiscoveryCatalog({
        opportunities,
        profile,
        applications,
        query: filters.query,
        personalizationEnabled: filters.personalizationEnabled,
      }),
    [
      opportunities,
      profile,
      applications,
      filters.query,
      filters.personalizationEnabled,
    ]
  );

  const recommendationSummary = useMemo(
    () =>
      buildUnifiedOpportunityRecommendations({
        opportunities,
        profile,
        applications,
        hiddenOpportunityIds,
      }),
    [opportunities, profile, applications, hiddenOpportunityIds]
  );

  const filteredItems = useMemo(
    () =>
      applyDiscoveryFilters(evaluatedCatalog, filters, hiddenOpportunityIds),
    [evaluatedCatalog, filters, hiddenOpportunityIds]
  );

  const sortedResults = useMemo(
    () => sortDiscoveryItems(filteredItems, sortBy),
    [filteredItems, sortBy]
  );

  const mobilePreviewCount = useMemo(
    () =>
      applyDiscoveryFilters(
        evaluatedCatalog,
        mobileDraftFilters,
        hiddenOpportunityIds
      ).length,
    [evaluatedCatalog, mobileDraftFilters, hiddenOpportunityIds]
  );

  const suggestions = useMemo(
    () => generateSearchSuggestions(opportunities, searchInput, 7),
    [opportunities, searchInput]
  );

  const activeFilterChips = useMemo(
    () => getActiveFilterChips(filters),
    [filters]
  );

  const totalActiveCount = useMemo(
    () =>
      opportunities.filter((o) => o.status === 'published' && !o.isDemoData)
        .length,
    [opportunities]
  );

  const pillarCounts = useMemo(() => {
    const counts: Record<Exclude<CategoryPillarId, 'all'>, number> = {
      career_experience: 0,
      financial_aid: 0,
      academic_research: 0,
      competitions_challenges: 0,
      government_exams: 0,
    };
    for (const opp of opportunities) {
      if (opp.status !== 'published' || opp.isDemoData) continue;
      for (const p of CATEGORY_PILLARS) {
        if (p.id === 'all') continue;
        if (p.categories.includes(opp.category)) {
          counts[p.id] = (counts[p.id] || 0) + 1;
        }
      }
    }
    return counts;
  }, [opportunities]);

  const visibleResults = useMemo(
    () => sortedResults.slice(0, visibleCount),
    [sortedResults, visibleCount]
  );

  // ---------------------------------------------------------------------------
  // 4. FILTER MUTATION HELPERS
  // ---------------------------------------------------------------------------
  const updateFilter = useCallback(
    <K extends keyof DiscoveryFilterState>(
      key: K,
      value: DiscoveryFilterState[K]
    ) => {
      setFilters((prev) => ({ ...prev, [key]: value }));
      setVisibleCount(12);
    },
    []
  );

  const handleClearAllFilters = useCallback(
    (preserveQuery = false) => {
      const next = clearAllDiscoveryFilters(filters, { preserveQuery });
      setFilters(next);
      if (!preserveQuery) {
        setSearchInput('');
      }
      setVisibleCount(12);
    },
    [filters]
  );

  const handleSelectSuggestion = (
    queryValue: string,
    type: string,
    category?: OpportunityCategory,
    opportunityId?: string
  ) => {
    if (type === 'opportunity' && opportunityId) {
      setIsSearchFocused(false);
      onInspectOpportunity(opportunityId);
      return;
    }
    if (type === 'category' && category) {
      setFilters((prev) => ({
        ...prev,
        category,
        categoryPillar: 'all',
      }));
      setIsSearchFocused(false);
      return;
    }
    setSearchInput(queryValue);
    setFilters((prev) => ({ ...prev, query: queryValue }));
    setIsSearchFocused(false);
    setActiveSuggestionIndex(-1);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isSearchFocused || suggestions.length === 0) {
      if (e.key === 'Enter') {
        setIsSearchFocused(false);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestionIndex((prev) =>
        prev < suggestions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestionIndex((prev) =>
        prev > 0 ? prev - 1 : suggestions.length - 1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (
        activeSuggestionIndex >= 0 &&
        activeSuggestionIndex < suggestions.length
      ) {
        const chosen = suggestions[activeSuggestionIndex];
        handleSelectSuggestion(
          chosen.queryValue,
          chosen.type,
          chosen.category,
          chosen.opportunityId
        );
      } else {
        setIsSearchFocused(false);
      }
    } else if (e.key === 'Escape') {
      setIsSearchFocused(false);
      setActiveSuggestionIndex(-1);
    }
  };

  const handleSaveCurrentPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const label =
      presetNameInput.trim() ||
      filters.query.trim() ||
      (filters.category !== 'All' ? filters.category : 'Custom Radar View');
    const newPreset: SavedDiscoveryPreset = {
      id: `preset-${Date.now()}`,
      name: label,
      createdAt: new Date().toISOString().split('T')[0],
      filters: { ...filters },
      sortBy,
    };
    setSavedSearches((prev) => [newPreset, ...prev]);
    setPresetNameInput('');
    setShowSavePresetInput(false);
    setToastFeedback(`Saved search preset "${label}"`);
    setTimeout(() => setToastFeedback(null), 3500);
  };

  const handleHideOpportunity = (oppId: string) => {
    setHiddenOpportunityIds((prev) =>
      prev.includes(oppId) ? prev : [...prev, oppId]
    );
    setToastFeedback('Opportunity hidden from your feed.');
    setTimeout(() => setToastFeedback(null), 3500);
  };

  const handleReportOpportunity = (oppId: string, reason: string) => {
    setReportedOpportunityIds((prev) => ({ ...prev, [oppId]: reason }));
    setToastFeedback(
      'Flagged for verification audit. Our source governance queue has logged this listing.'
    );
    setTimeout(() => setToastFeedback(null), 4000);
  };

  // ---------------------------------------------------------------------------
  // 5. SHARED FILTER CONTROLS RENDERER (SIDEBAR & MOBILE DRAWER)
  // ---------------------------------------------------------------------------
  const renderFilterControls = (
    targetFilters: DiscoveryFilterState,
    onMutate: <K extends keyof DiscoveryFilterState>(
      key: K,
      value: DiscoveryFilterState[K]
    ) => void
  ) => {
    return (
      <div className="space-y-5">
        {/* SECTION A: ACADEMIC & ELIGIBILITY FIT */}
        <div className="border-b border-[#293650] pb-4">
          <button
            type="button"
            onClick={() =>
              setOpenFilterSections((s) => ({ ...s, academic: !s.academic }))
            }
            className="w-full flex items-center justify-between text-left py-1 text-xs font-semibold uppercase tracking-wider text-[#F8FAFC] cursor-pointer"
          >
            <span>Academic &amp; Eligibility Fit</span>
            <ChevronDown
              className={`w-4 h-4 text-[#A7B4CC] transition-transform ${
                openFilterSections.academic ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openFilterSections.academic && (
            <div className="mt-3 space-y-4">
              {/* Eligibility Mode */}
              <div>
                <label className="block text-xs font-medium text-[#A7B4CC] mb-1.5">
                  Eligibility Match Level
                </label>
                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      { id: 'All', label: 'All Opportunities (Full Context)' },
                      {
                        id: 'likely_eligible',
                        label: `Eligible for Me (${recommendationSummary.eligibleCount})`,
                      },
                      {
                        id: 'needs_checking',
                        label: `More Information Needed (${recommendationSummary.moreInformationNeededCount})`,
                      },
                      {
                        id: 'not_eligible',
                        label: `Potential Mismatch (${recommendationSummary.potentialMismatchCount})`,
                      },
                    ] as Array<{ id: EligibilityFilterMode; label: string }>
                  ).map((opt) => {
                    const active = targetFilters.eligibilityFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onMutate('eligibilityFilter', opt.id)}
                        className={`text-left px-3 py-2 rounded-lg text-xs font-medium border transition-all flex items-center justify-between cursor-pointer ${
                          active
                            ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#F8FAFC]'
                            : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC] hover:border-[#3B4C6E]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#C4B5FD] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Education Level */}
              <div>
                <label
                  htmlFor="filter-edu-level"
                  className="block text-xs font-medium text-[#A7B4CC] mb-1.5"
                >
                  Education Level
                </label>
                <SelectInput
                  id="filter-edu-level"
                  value={targetFilters.educationLevel}
                  onChange={(e) =>
                    onMutate(
                      'educationLevel',
                      e.target.value as EducationLevelFilter
                    )
                  }
                >
                  <option value="All">All Education Levels</option>
                  <option value="Undergraduate">Undergraduate</option>
                  <option value="Postgraduate">Postgraduate</option>
                  <option value="Recent graduate">Recent graduate</option>
                  <option value="Doctoral / PhD">Doctoral / PhD</option>
                </SelectInput>
              </div>

              {/* Academic Stage */}
              <div>
                <label
                  htmlFor="filter-academic-stage"
                  className="block text-xs font-medium text-[#A7B4CC] mb-1.5"
                >
                  Year of Study / Stage
                </label>
                <SelectInput
                  id="filter-academic-stage"
                  value={targetFilters.academicStage}
                  onChange={(e) =>
                    onMutate(
                      'academicStage',
                      e.target.value as AcademicStage | 'All'
                    )
                  }
                >
                  <option value="All">All Academic Stages</option>
                  {ACADEMIC_STAGES.map((stage) => (
                    <option key={stage} value={stage}>
                      {stage}
                    </option>
                  ))}
                </SelectInput>
              </div>

              {/* Graduation Year / Batch */}
              <div>
                <label
                  htmlFor="filter-grad-year"
                  className="block text-xs font-medium text-[#A7B4CC] mb-1.5"
                >
                  Graduation Batch
                </label>
                <SelectInput
                  id="filter-grad-year"
                  value={
                    targetFilters.graduationYear === 'All'
                      ? 'All'
                      : String(targetFilters.graduationYear)
                  }
                  onChange={(e) =>
                    onMutate(
                      'graduationYear',
                      e.target.value === 'All'
                        ? 'All'
                        : Number(e.target.value)
                    )
                  }
                >
                  <option value="All">All Graduation Years</option>
                  {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map((yr) => (
                    <option key={yr} value={yr}>
                      Class of {yr}
                    </option>
                  ))}
                </SelectInput>
              </div>

              {/* Branch / Discipline */}
              <div>
                <label
                  htmlFor="filter-branch"
                  className="block text-xs font-medium text-[#A7B4CC] mb-1.5"
                >
                  Branch / Discipline
                </label>
                <SelectInput
                  id="filter-branch"
                  value={targetFilters.branch}
                  onChange={(e) =>
                    onMutate('branch', e.target.value as BranchFilter)
                  }
                >
                  <option value="All">All Disciplines</option>
                  <option value="Computer Science & IT">
                    Computer Science &amp; IT
                  </option>
                  <option value="Electronics & Electrical">
                    Electronics &amp; Electrical
                  </option>
                  <option value="Mechanical, Aerospace & Civil">
                    Mechanical, Aerospace &amp; Civil
                  </option>
                  <option value="All STEM & Science">
                    All STEM &amp; Science
                  </option>
                  <option value="Open to All Disciplines">
                    Open to All Disciplines
                  </option>
                </SelectInput>
              </div>
            </div>
          )}
        </div>

        {/* SECTION B: OPPORTUNITY ATTRIBUTES */}
        <div className="border-b border-[#293650] pb-4">
          <button
            type="button"
            onClick={() =>
              setOpenFilterSections((s) => ({
                ...s,
                attributes: !s.attributes,
              }))
            }
            className="w-full flex items-center justify-between text-left py-1 text-xs font-semibold uppercase tracking-wider text-[#F8FAFC] cursor-pointer"
          >
            <span>Mode, Stipend &amp; Category</span>
            <ChevronDown
              className={`w-4 h-4 text-[#A7B4CC] transition-transform ${
                openFilterSections.attributes ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openFilterSections.attributes && (
            <div className="mt-3 space-y-4">
              {/* Work Mode */}
              <div>
                <span className="block text-xs font-medium text-[#A7B4CC] mb-1.5">
                  Location / Work Mode
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(['All', 'Remote', 'Hybrid', 'On-site'] as const).map(
                    (mode) => {
                      const active = targetFilters.workMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => onMutate('workMode', mode)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#22D3EE]/15 border-[#22D3EE] text-[#22D3EE]'
                              : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
                          }`}
                        >
                          {mode}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Compensation Filter */}
              <div>
                <label
                  htmlFor="filter-comp"
                  className="block text-xs font-medium text-[#A7B4CC] mb-1.5"
                >
                  Compensation / Funding Type
                </label>
                <SelectInput
                  id="filter-comp"
                  value={targetFilters.compensationFilter}
                  onChange={(e) =>
                    onMutate(
                      'compensationFilter',
                      e.target.value as CompensationCategoryFilter
                    )
                  }
                >
                  <option value="All">All Benefits</option>
                  <option value="paid">Paid (Stipend / Salary)</option>
                  <option value="scholarships_funded">
                    Scholarships &amp; Funded Grants
                  </option>
                  <option value="prize_pool">Hackathon Prize Pools</option>
                  <option value="unpaid_academic">
                    Unpaid / Academic Credit
                  </option>
                </SelectInput>
              </div>

              {/* Specific Category */}
              <div>
                <label
                  htmlFor="filter-category"
                  className="block text-xs font-medium text-[#A7B4CC] mb-1.5"
                >
                  Specific Category
                </label>
                <SelectInput
                  id="filter-category"
                  value={targetFilters.category}
                  onChange={(e) =>
                    onMutate(
                      'category',
                      e.target.value as OpportunityCategory | 'All'
                    )
                  }
                >
                  <option value="All">All 13 Categories</option>
                  {OPPORTUNITY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </SelectInput>
              </div>
            </div>
          )}
        </div>

        {/* SECTION C: DEADLINES & VERIFICATION */}
        <div>
          <button
            type="button"
            onClick={() =>
              setOpenFilterSections((s) => ({ ...s, trust: !s.trust }))
            }
            className="w-full flex items-center justify-between text-left py-1 text-xs font-semibold uppercase tracking-wider text-[#F8FAFC] cursor-pointer"
          >
            <span>Deadlines &amp; Source Trust</span>
            <ChevronDown
              className={`w-4 h-4 text-[#A7B4CC] transition-transform ${
                openFilterSections.trust ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openFilterSections.trust && (
            <div className="mt-3 space-y-4">
              {/* Deadline Window */}
              <div>
                <label
                  htmlFor="filter-deadline-window"
                  className="block text-xs font-medium text-[#A7B4CC] mb-1.5"
                >
                  Deadline Window
                </label>
                <SelectInput
                  id="filter-deadline-window"
                  value={targetFilters.deadlineWindow}
                  onChange={(e) =>
                    onMutate(
                      'deadlineWindow',
                      e.target.value as DeadlineWindowFilter
                    )
                  }
                >
                  <option value="All">All Open &amp; Upcoming</option>
                  <option value="within_7d">Closing within 7 days</option>
                  <option value="within_30d">Closing within 30 days</option>
                  <option value="rolling">Rolling applications</option>
                  <option value="closed_expired">
                    Include Recently Closed
                  </option>
                </SelectInput>
              </div>

              {/* Source Verification Filter */}
              <div>
                <label
                  htmlFor="filter-source-ver"
                  className="block text-xs font-medium text-[#A7B4CC] mb-1.5"
                >
                  Source Verification Level
                </label>
                <SelectInput
                  id="filter-source-ver"
                  value={targetFilters.sourceVerificationFilter}
                  onChange={(e) =>
                    onMutate(
                      'sourceVerificationFilter',
                      e.target.value as SourceVerificationFilter
                    )
                  }
                >
                  <option value="All">All Verified &amp; Partner Sources</option>
                  <option value="official_only">Official Portals Only</option>
                  <option value="verified_all">All Verified Sources</option>
                </SelectInput>
              </div>

              <div className="pt-2 border-t border-[#293650] space-y-3">
                <ToggleSwitch
                  checked={Boolean(targetFilters.onlySaved)}
                  onChange={(val) => onMutate('onlySaved', val)}
                  label="Saved Opportunities Only"
                  description="Filter to opportunities saved in your tracker."
                />
                <ToggleSwitch
                  checked={targetFilters.onlyNewlyDiscovered}
                  onChange={(val) => onMutate('onlyNewlyDiscovered', val)}
                  label="Newly Discovered Only"
                  description="Show listings verified within the last 48 hours."
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="student-journey space-y-5">
      {/* =====================================================================
          5.1 DISCOVERY HEADER & COMPACT PASSPORT CONTEXT BAR
         ===================================================================== */}
      <section className="student-page-heading">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-[#22D3EE]">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Discover</span>
            </div>
            <h1 className="font-display font-bold text-2xl sm:text-4xl text-[#F8FAFC] tracking-tight">
              Find opportunities worth your time.
            </h1>
            <p className="text-sm sm:text-base text-[#A7B4CC]">
              Find your fit by interests, skills and graduation year.
            </p>
          </div>

          {/* Compact Passport Context Card */}
          <div className="rounded-xl border border-[#293650] bg-[#0B1020]/90 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 lg:min-w-[380px]">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                <UserCheck
                  className="w-4 h-4 text-[#22D3EE]"
                  aria-hidden="true"
                />
                <span>Your Passport</span>
                {isProfileIncomplete && (
                  <span className="px-2 py-0.5 rounded bg-[#FBBF24]/15 border border-[#FBBF24]/40 text-[#FBBF24] text-[10px] font-semibold">
                    Incomplete
                  </span>
                )}
              </div>
              <p className="text-xs text-[#A7B4CC]">
                {profile.degree} ({profile.branch}) · Class of{' '}
                {profile.graduationYear} · {profile.skills.length} skills
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={onEditPassport}>
              Edit Passport
            </Button>
          </div>
        </div>
      </section>

      {/* =====================================================================
          5.2 SEARCH BAR & QUICK ACTIONS TOOLBAR
         ===================================================================== */}
      <section className="student-search-toolbar space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          {/* Search Combobox */}
          <div ref={searchContainerRef} className="relative flex-1">
            <div className="relative flex items-center">
              <Search
                className="w-4 h-4 text-[#A7B4CC] absolute left-3.5 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                role="combobox"
                aria-expanded={isSearchFocused && suggestions.length > 0}
                aria-controls="radar-search-suggestions"
                aria-label="Search opportunities by title, organization, skill, exam, or acronym"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setIsSearchFocused(true);
                  setActiveSuggestionIndex(-1);
                }}
                onFocus={() => setIsSearchFocused(true)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search roles, organizations or skills..."
                className="w-full bg-[#0B1020] border border-[#293650] rounded-xl pl-10 pr-10 py-3 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#22D3EE] focus:border-transparent transition-all"
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="Clear search query"
                  onClick={() => {
                    setSearchInput('');
                    updateFilter('query', '');
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-3 p-1 rounded-md text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Autocomplete Dropdown */}
            {isSearchFocused && suggestions.length > 0 && (
              <div
                id="radar-search-suggestions"
                role="listbox"
                className="absolute left-0 right-0 top-full mt-2 z-30 rounded-xl border border-[#293650] bg-[#121A2F] shadow-2xl overflow-hidden divide-y divide-[#293650]/60"
              >
                <div className="px-3.5 py-2 bg-[#0B1020] flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#A7B4CC]">
                  <span>Suggested Searches &amp; Matches</span>
                  <span className="font-mono text-[10px]">
                    ↑↓ to navigate · Enter
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto">
                  {suggestions.map((sug, idx) => {
                    const isHighlighted = idx === activeSuggestionIndex;
                    return (
                      <button
                        key={sug.id}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        onClick={() =>
                          handleSelectSuggestion(
                            sug.queryValue,
                            sug.type,
                            sug.category,
                            sug.opportunityId
                          )
                        }
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer ${
                          isHighlighted
                            ? 'bg-[#18233B] text-[#F8FAFC]'
                            : 'text-[#A7B4CC] hover:bg-[#18233B] hover:text-[#F8FAFC]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Search className="w-3.5 h-3.5 text-[#22D3EE] shrink-0" />
                          <span className="font-medium text-[#F8FAFC] truncate">
                            {sug.label}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-[#A7B4CC] bg-[#0B1020] border border-[#293650] px-2 py-0.5 rounded shrink-0">
                          {sug.sublabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Quick Sort & Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setMobileDraftFilters(filters);
                setIsMobileFilterOpen(true);
              }}
              iconLeft={
                <SlidersHorizontal className="w-4 h-4 text-[#22D3EE]" />
              }
            >
              Advanced Filters{' '}
              {activeFilterChips.length > 0
                ? `(${activeFilterChips.length})`
                : ''}
            </Button>

            {/* Sort Select */}
            <div className="flex items-center gap-2 bg-[#0B1020] border border-[#293650] rounded-xl px-3 py-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#A7B4CC] shrink-0" />
              <label htmlFor="radar-sort-select" className="sr-only">
                Sort opportunities
              </label>
              <select
                id="radar-sort-select"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as DiscoverySortOption)
                }
                className="bg-transparent text-xs font-semibold text-[#F8FAFC] focus:outline-none cursor-pointer pr-2 py-1"
              >
                <option value="relevance" className="bg-[#121A2F]">
                  Sort: Best Relevance
                </option>
                <option value="deadline_soonest" className="bg-[#121A2F]">
                  Sort: Closing Soonest
                </option>
                <option value="newest_discovered" className="bg-[#121A2F]">
                  Sort: Newest Discovered
                </option>
                <option value="recently_verified" className="bg-[#121A2F]">
                  Sort: Recently Verified
                </option>
                <option value="stipend_high_to_low" className="bg-[#121A2F]">
                  Sort: Stipend High to Low
                </option>
              </select>
            </div>

            {/* Submit Opportunity */}
            <Button
              variant="primary"
              size="md"
              onClick={onOpenSubmitModal}
              iconLeft={<Plus className="w-4 h-4" />}
            >
              Submit Listing
            </Button>
          </div>
        </div>
      </section>

      {/* =====================================================================
          5.3 CATEGORY EXPLORATION ROW (PILLAR CARDS)
         ===================================================================== */}
      <section aria-label="Opportunity category pillars" className="space-y-3">
        <div className="student-category-strip">
          {/* All Pillars Card */}
          <button
            type="button"
            onClick={() => {
              updateFilter('categoryPillar', 'all');
              updateFilter('category', 'All');
            }}
            className={`text-left rounded-xl p-3.5 border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
              filters.categoryPillar === 'all' && filters.category === 'All'
                ? 'bg-[#18233B] border-[#8B5CF6] text-[#F8FAFC] shadow-[0_8px_20px_rgba(139,92,246,0.18)]'
                : 'bg-[#121A2F] border-[#293650] text-[#A7B4CC] hover:bg-[#18233B] hover:text-[#F8FAFC]'
            }`}
          >
            <div className="flex items-center justify-between">
              <Layers className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
              <span className="font-mono text-[11px] font-semibold text-[#F8FAFC] bg-[#0B1020] px-2 py-0.5 rounded border border-[#293650]">
                {totalActiveCount}
              </span>
            </div>
            <div className="font-display font-bold text-xs text-[#F8FAFC]">
              All opportunities
            </div>
          </button>

          {CATEGORY_PILLARS.map((pillar) => {
            if (pillar.id === 'all') return null;
            const Icon = PILLAR_ICONS[pillar.id];
            const isSelected = filters.categoryPillar === pillar.id;
            const count = pillarCounts[pillar.id] ?? 0;

            return (
              <button
                key={pillar.id}
                type="button"
                onClick={() => {
                  updateFilter(
                    'categoryPillar',
                    isSelected ? 'all' : pillar.id
                  );
                  updateFilter('category', 'All');
                }}
                className={`text-left rounded-xl p-3.5 border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
                  isSelected
                    ? 'bg-[#18233B] border-[#8B5CF6] text-[#F8FAFC] shadow-[0_8px_20px_rgba(139,92,246,0.18)]'
                    : 'bg-[#121A2F] border-[#293650] text-[#A7B4CC] hover:bg-[#18233B] hover:text-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Icon
                    className={`w-4 h-4 ${
                      isSelected ? 'text-[#C4B5FD]' : 'text-[#22D3EE]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-[11px] font-semibold text-[#F8FAFC] bg-[#0B1020] px-2 py-0.5 rounded border border-[#293650]">
                    {count}
                  </span>
                </div>
                <div className="font-display font-bold text-xs text-[#F8FAFC] line-clamp-1">
                  {pillar.shortTitle}
                </div>
              </button>
            );
          })}
        </div>

        {/* PROMPT 24: PERSONALIZED ELIGIBILITY & RECOMMENDATION SUMMARY BAR + 7 VIEW TABS */}
        <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-3.5 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#F8FAFC]">
                <Sparkles className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
                <span>Personalized Eligibility &amp; Match Summary:</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-[#8B5CF6]/15 border border-[#8B5CF6]/35 text-[#C4B5FD] font-mono text-[11px]">
                {recommendationSummary.eligibleCount} Eligible
              </span>
              <span className="px-2 py-0.5 rounded bg-[#22D3EE]/15 border border-[#22D3EE]/30 text-[#22D3EE] font-mono text-[11px]">
                {recommendationSummary.strongMatchesCount} Best Matches
              </span>
              <span className="px-2 py-0.5 rounded bg-[#FBBF24]/15 border border-[#FBBF24]/30 text-[#FBBF24] font-mono text-[11px]">
                {recommendationSummary.moreInformationNeededCount} More Info Needed
              </span>
              <span className="px-2 py-0.5 rounded bg-[#F87171]/15 border border-[#F87171]/30 text-[#F87171] font-mono text-[11px]">
                {recommendationSummary.potentialMismatchCount} Potential Mismatch
              </span>
            </div>

            {recommendationSummary.profileCompletenessMessage && (
              <button
                type="button"
                onClick={onEditPassport}
                className="text-left text-xs font-medium text-[#22D3EE] hover:underline cursor-pointer"
              >
                {recommendationSummary.profileCompletenessMessage} →
              </button>
            )}
          </div>

          {/* 7 Prompt 24 Personalized Discovery Filter Shortcuts */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#293650]/70">
            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  eligibilityFilter: 'All',
                  deadlineWindow: 'All',
                  onlyNewlyDiscovered: false,
                  onlySaved: false,
                }));
                setSortBy('relevance');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filters.eligibilityFilter === 'All' &&
                filters.deadlineWindow === 'All' &&
                !filters.onlyNewlyDiscovered &&
                !filters.onlySaved
                  ? 'bg-[#18233B] border-[#8B5CF6] text-[#F8FAFC]'
                  : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
              }`}
            >
              All opportunities ({recommendationSummary.totalEvaluated})
            </button>

            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  eligibilityFilter: 'likely_eligible',
                  deadlineWindow: 'All',
                  onlyNewlyDiscovered: false,
                }));
                setSortBy('relevance');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filters.eligibilityFilter === 'likely_eligible' &&
                sortBy === 'relevance' &&
                filters.deadlineWindow === 'All' &&
                !filters.onlyNewlyDiscovered
                  ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#C4B5FD]'
                  : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
              }`}
            >
              Eligible for me ({recommendationSummary.eligibleCount})
            </button>

            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  eligibilityFilter: 'likely_eligible',
                  deadlineWindow: 'All',
                  onlyNewlyDiscovered: false,
                }));
                setSortBy('relevance');
              }}
              className="px-2.5 py-1 rounded-lg text-xs font-medium border bg-[#0B1020] border-[#293650] text-[#22D3EE] hover:border-[#22D3EE]/50 transition-colors cursor-pointer"
            >
              Best matches ({recommendationSummary.strongMatchesCount})
            </button>

            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  eligibilityFilter: 'needs_checking',
                  deadlineWindow: 'All',
                  onlyNewlyDiscovered: false,
                }));
                setSortBy('relevance');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filters.eligibilityFilter === 'needs_checking'
                  ? 'bg-[#FBBF24]/20 border-[#FBBF24] text-[#FBBF24]'
                  : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
              }`}
            >
              More information needed ({recommendationSummary.moreInformationNeededCount})
            </button>

            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  eligibilityFilter: 'not_eligible',
                  deadlineWindow: 'All',
                  onlyNewlyDiscovered: false,
                }));
                setSortBy('relevance');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filters.eligibilityFilter === 'not_eligible'
                  ? 'bg-[#F87171]/20 border-[#F87171] text-[#F87171]'
                  : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
              }`}
            >
              Potential mismatch ({recommendationSummary.potentialMismatchCount})
            </button>

            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  onlyNewlyDiscovered: true,
                  deadlineWindow: 'All',
                }));
                setSortBy('newest_discovered');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filters.onlyNewlyDiscovered
                  ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#C4B5FD]'
                  : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
              }`}
            >
              Recently added
            </button>

            <button
              type="button"
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  deadlineWindow: 'within_30d',
                  onlyNewlyDiscovered: false,
                }));
                setSortBy('deadline_soonest');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                filters.deadlineWindow === 'within_30d' &&
                sortBy === 'deadline_soonest'
                  ? 'bg-[#FBBF24]/20 border-[#FBBF24] text-[#FBBF24]'
                  : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
              }`}
            >
              Closing soon ({recommendationSummary.closingSoonEligibleCount} eligible)
            </button>
          </div>
        </div>
      </section>

      {toastFeedback && (
        <InlineAlert
          variant="info"
          message={toastFeedback}
          onDismiss={() => setToastFeedback(null)}
        />
      )}

      {/* =====================================================================
          5.4 & 5.6 MAIN WORKSPACE: SIDEBAR FILTERS + 2-COLUMN CARD GRID
         ===================================================================== */}
      <div className="flex flex-col lg:flex-row items-start gap-6">
        {/* DESKTOP FILTER SIDEBAR */}
        <aside
          aria-label="Opportunity filters"
          className="student-filter-sidebar hidden lg:block w-[260px] shrink-0 space-y-4 sticky top-20"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#293650]">
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
              <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
                Refine Feed
              </h2>
            </div>
            {activeFilterChips.length > 0 && (
              <button
                type="button"
                onClick={() => handleClearAllFilters(false)}
                className="text-xs font-semibold text-[#22D3EE] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset ({activeFilterChips.length})
              </button>
            )}
          </div>

          {renderFilterControls(filters, updateFilter)}

          {/* Saved Search Presets */}
          <div className="pt-4 border-t border-[#293650] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#A7B4CC]">
                Saved Presets
              </span>
              <button
                type="button"
                onClick={() => setShowSavePresetInput((v) => !v)}
                className="text-xs font-semibold text-[#C4B5FD] hover:text-[#F8FAFC] cursor-pointer"
              >
                {showSavePresetInput ? 'Cancel' : '+ Save Current'}
              </button>
            </div>

            {showSavePresetInput && (
              <form onSubmit={handleSaveCurrentPreset} className="space-y-2">
                <input
                  type="text"
                  value={presetNameInput}
                  onChange={(e) => setPresetNameInput(e.target.value)}
                  placeholder="Preset name (e.g., Remote 2027 Internships)"
                  className="w-full bg-[#0B1020] border border-[#293650] rounded-lg px-2.5 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="w-full"
                >
                  Save Preset
                </Button>
              </form>
            )}

            {savedSearches.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                Save frequent filter combinations for 1-click access.
              </p>
            ) : (
              <div className="space-y-1.5">
                {savedSearches.map((preset) => (
                  <div
                    key={preset.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B1020] border border-[#293650] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setFilters(preset.filters);
                        setSortBy(preset.sortBy);
                        setSearchInput(preset.filters.query);
                      }}
                      className="text-[#F8FAFC] hover:text-[#22D3EE] font-medium truncate text-left cursor-pointer"
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete preset ${preset.name}`}
                      onClick={() =>
                        setSavedSearches((prev) =>
                          prev.filter((p) => p.id !== preset.id)
                        )
                      }
                      className="text-[#64748B] hover:text-[#F87171] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {hiddenOpportunityIds.length > 0 && (
              <div className="pt-2 border-t border-[#293650] flex items-center justify-between text-xs text-[#A7B4CC]">
                <span className="inline-flex items-center gap-1">
                  <EyeOff className="w-3.5 h-3.5" />
                  {hiddenOpportunityIds.length} hidden
                </span>
                <button
                  type="button"
                  onClick={() => setHiddenOpportunityIds([])}
                  className="text-[#22D3EE] hover:underline font-medium cursor-pointer"
                >
                  Restore all
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* OPPORTUNITY FEED COLUMN */}
        <div className="flex-1 min-w-0 space-y-5 w-full">
          {/* 5.5 COMPACT RESULT SUMMARY BAR */}
          <div className="rounded-xl border border-[#293650] bg-[#121A2F] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#A7B4CC]">
              <span>
                Showing{' '}
                <strong className="font-mono font-bold text-[#F8FAFC]">
                  {sortedResults.length}
                </strong>{' '}
                of{' '}
                <span className="font-mono text-[#F8FAFC]">
                  {totalActiveCount}
                </span>{' '}
                verified opportunities
              </span>
            </div>

            <div className="flex items-center gap-3">
              {/* Quick Eligibility & Saved Toggles */}
              <div className="hidden sm:flex items-center gap-1 bg-[#0B1020] p-1 rounded-lg border border-[#293650]">
                <button
                  type="button"
                  onClick={() => updateFilter('eligibilityFilter', 'All')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    filters.eligibilityFilter === 'All' && !filters.onlySaved
                      ? 'bg-[#18233B] text-[#F8FAFC]'
                      : 'text-[#A7B4CC] hover:text-[#F8FAFC]'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateFilter('eligibilityFilter', 'likely_eligible')
                  }
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    filters.eligibilityFilter === 'likely_eligible'
                      ? 'bg-[#8B5CF6]/20 text-[#C4B5FD]'
                      : 'text-[#A7B4CC] hover:text-[#F8FAFC]'
                  }`}
                >
                  Eligible Only
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateFilter('onlySaved', !filters.onlySaved)
                  }
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1 cursor-pointer ${
                    filters.onlySaved
                      ? 'bg-[#8B5CF6]/20 text-[#C4B5FD]'
                      : 'text-[#A7B4CC] hover:text-[#F8FAFC]'
                  }`}
                >
                  <Bookmark className="w-3 h-3" />
                  <span>Saved ({applications.length})</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowDiagnosticsDrawer((v) => !v)}
                className="text-xs font-mono text-[#A7B4CC] hover:text-[#22D3EE] transition-colors cursor-pointer"
              >
                {showDiagnosticsDrawer ? 'Hide Ranking Trace' : 'Ranking Info'}
              </button>
            </div>
          </div>

          {/* Incomplete Profile Notice when sorting by Relevance */}
          {sortBy === 'relevance' && isProfileIncomplete && (
            <div className="rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="text-[#F8FAFC]">
                <strong>Personalization is limited until your profile is complete:</strong>{' '}
                Best Relevance ranking uses your degree, branch, graduation year, and skills. Missing fields are not penalized.
              </span>
              <button
                type="button"
                onClick={onEditPassport}
                className="font-semibold text-[#22D3EE] hover:underline shrink-0 cursor-pointer"
              >
                Complete Passport →
              </button>
            </div>
          )}

          {/* Active Filter Chips Bar */}
          {activeFilterChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {activeFilterChips.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#18233B] border border-[#293650] text-xs font-medium text-[#F8FAFC]"
                >
                  <span>
                    {chip.groupLabel}: {chip.valueLabel}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove filter ${chip.groupLabel}`}
                    onClick={() =>
                      setFilters((prev) =>
                        removeSingleDiscoveryFilter(prev, chip.onRemoveKey)
                      )
                    }
                    className="text-[#A7B4CC] hover:text-[#F87171] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => handleClearAllFilters(false)}
                className="text-xs font-semibold text-[#22D3EE] hover:underline px-2 py-1 cursor-pointer"
              >
                Clear all
              </button>
            </div>
          )}

          {/* Optional Ranking Trace Inspector */}
          {showDiagnosticsDrawer && (
            <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-[#F8FAFC]">
                  Deterministic Ranking &amp; Eligibility Trace
                </span>
                <button
                  type="button"
                  onClick={() => setShowDiagnosticsDrawer(false)}
                  className="text-[#A7B4CC] hover:text-[#F8FAFC] cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#293650] text-[#A7B4CC]">
                      <th className="py-2 pr-3">Opportunity</th>
                      <th className="py-2 px-3">Rank Score</th>
                      <th className="py-2 px-3">Matched Fields</th>
                      <th className="py-2 pl-3">Status &amp; Deadline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#293650]/50">
                    {sortedResults.slice(0, 6).map((item) => (
                      <tr key={item.opp.id}>
                        <td className="py-2 pr-3 font-medium text-[#F8FAFC]">
                          {item.opp.title}
                        </td>
                        <td className="py-2 px-3 font-mono text-[#22D3EE]">
                          {item.searchMatch.score} (Elig +
                          {item.searchMatch.eligibilityScoreBoost}, Urg +
                          {item.searchMatch.urgencyScoreBoost})
                        </td>
                        <td className="py-2 px-3 text-[#A7B4CC]">
                          {item.searchMatch.matchedFields.join(', ') ||
                            'Baseline feed'}
                        </td>
                        <td className="py-2 pl-3 font-mono text-[#A7B4CC]">
                          {item.eligibility.status} · {item.opp.deadline}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Catalogue error state if backend catalogue is unavailable */}
          {catalogueError && (
            <InlineAlert
              variant="error"
              title="Catalogue connection status"
              message={catalogueError}
            />
          )}

          {/* 5.6 OPPORTUNITY CARDS GRID (2-COLUMN DESKTOP, 1-COLUMN MOBILE) */}
          {isCatalogueLoading && opportunities.length === 0 ? (
            <div
              className="grid grid-cols-1 xl:grid-cols-2 gap-5"
              data-testid="discovery-catalogue-loading"
            >
              <OpportunityCardSkeleton />
              <OpportunityCardSkeleton />
              <OpportunityCardSkeleton />
              <OpportunityCardSkeleton />
            </div>
          ) : sortedResults.length === 0 ? (
            <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#18233B] border border-[#293650] flex items-center justify-center mx-auto text-[#22D3EE]">
                <Search className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-lg mx-auto">
                <h3 className="font-display font-bold text-lg text-[#F8FAFC]">
                  {filters.query.trim()
                    ? `No opportunities found for "${filters.query.trim()}"`
                    : 'No opportunities match this exact filter combination'}
                </h3>
                <p className="text-xs text-[#A7B4CC] leading-relaxed">
                  {filters.query.trim()
                    ? 'Try clearing your search query, checking for spelling variations, or removing active filters.'
                    : 'Try broadening one of your active filters or switching to a wider deadline window.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                {filters.query.trim() && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchInput('');
                      updateFilter('query', '');
                    }}
                  >
                    Clear search (&ldquo;{filters.query.trim()}&rdquo;)
                  </Button>
                )}
                {activeFilterChips.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleClearAllFilters(true)}
                  >
                    Clear active filters ({activeFilterChips.length})
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleClearAllFilters(false)}
                >
                  Return to full Opportunity Radar
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {visibleResults.map(
                  ({ opp, eligibility, searchMatch, matchingReasons, mismatchReasons }) => (
                    <OpportunityCard
                      key={opp.id}
                      opportunity={opp}
                      eligibility={eligibility}
                      savedStage={getAppStage(opp.id)}
                      onSaveToggle={(id, stage) => onUpdateStage(id, stage)}
                      onInspect={(id) => onInspectOpportunity(id)}
                      matchedFields={
                        filters.query.trim()
                          ? searchMatch.matchedFields
                          : undefined
                      }
                      matchReasons={
                        filters.eligibilityFilter === 'not_eligible' &&
                        mismatchReasons &&
                        mismatchReasons.length > 0
                          ? mismatchReasons
                          : matchingReasons && matchingReasons.length > 0
                          ? matchingReasons
                          : searchMatch.matchReasons
                      }
                      onHide={handleHideOpportunity}
                      onReport={handleReportOpportunity}
                      isReported={Boolean(reportedOpportunityIds[opp.id])}
                    />
                  )
                )}
              </div>

              {/* Pagination Footer */}
              {sortedResults.length > visibleCount && (
                <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <span className="text-xs text-[#A7B4CC]">
                    Showing{' '}
                    <strong className="font-mono text-[#F8FAFC]">
                      {visibleResults.length}
                    </strong>{' '}
                    of{' '}
                    <strong className="font-mono text-[#F8FAFC]">
                      {sortedResults.length}
                    </strong>{' '}
                    matching opportunities
                  </span>
                  <div className="flex items-center gap-3">
                    <Button
                      variant="secondary"
                      size="md"
                      onClick={() => setVisibleCount((prev) => prev + 12)}
                    >
                      Show more opportunities (
                      {sortedResults.length - visibleCount} remaining)
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* =====================================================================
          MOBILE FILTER DRAWER / MODAL
         ===================================================================== */}
      <AccessibleModal
        isOpen={isMobileFilterOpen}
        onClose={() => setIsMobileFilterOpen(false)}
        title="Filter Opportunities"
        subtitle={`Adjust filters and apply to view ${mobilePreviewCount} matching ${
          mobilePreviewCount === 1 ? 'opportunity' : 'opportunities'
        }.`}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-6">
          {renderFilterControls(mobileDraftFilters, (key, val) => {
            setMobileDraftFilters((prev) => ({
              ...prev,
              [key]: val,
            }));
          })}

          <div className="pt-4 border-t border-[#293650] flex items-center justify-between gap-3">
            <Button
              variant="ghost"
              size="md"
              onClick={() =>
                setMobileDraftFilters(
                  clearAllDiscoveryFilters(mobileDraftFilters, {
                    preserveQuery: true,
                  })
                )
              }
            >
              Clear all
            </Button>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="md"
                onClick={() => setIsMobileFilterOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  setFilters(mobileDraftFilters);
                  setIsMobileFilterOpen(false);
                }}
              >
                Apply filters ({mobilePreviewCount})
              </Button>
            </div>
          </div>
        </div>
      </AccessibleModal>
    </div>
  );
}
