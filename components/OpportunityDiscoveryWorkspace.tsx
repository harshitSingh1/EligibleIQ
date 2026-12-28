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
  ListFilter as GuideSymbol,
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
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from './ExperienceState';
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
  isCatalogueRefreshing?: boolean;
  catalogueLastUpdatedAt?: string | null;
  catalogueError?: string | null;
  isOffline?: boolean;
  onRetryCatalogue?: () => void;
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
  isCatalogueRefreshing = false,
  catalogueLastUpdatedAt = null,
  catalogueError = null,
  isOffline = false,
  onRetryCatalogue,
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
  const [isDesktopFiltersOpen, setIsDesktopFiltersOpen] = useState(false);
  const [showSecondaryViews, setShowSecondaryViews] = useState(false);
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
    () => isSearchFocused ? generateSearchSuggestions(opportunities, searchInput, 7) : [],
    [isSearchFocused, opportunities, searchInput]
  );

  const relatedGuides = [
    {label:'Google Summer of Code',slug:'gsoc',terms:/software|developer|sde|gsoc|open.source|python|coding/i},
    {label:'LFX Mentorship',slug:'lfx-mentorship',terms:/lfx|software|linux|open.source/i},
    {label:'Smart India Hackathon',slug:'sih',terms:/hackathon|competition|\bsih\b/i},
    {label:'TCS iON NQT',slug:'tcs-ion-nqt',terms:/nqt|tcs|fresher/i},
    {label:'GATE pathways',slug:'gate-psu-research',terms:/\bgate\b|psu|government/i},
    {label:'NPTEL internships',slug:'nptel-internships',terms:/intern|nptel|research/i},
  ].filter(guide=>guide.terms.test(filters.query)).slice(0,3);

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
      setSearchInput('');
      setFilters((prev) => ({
        ...prev,
        query: '',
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
        <div className="border-b border-[var(--eiq-border)] pb-4">
          <button
            type="button"
            onClick={() =>
              setOpenFilterSections((s) => ({ ...s, academic: !s.academic }))
            }
            className="w-full flex items-center justify-between text-left py-1 text-xs font-semibold uppercase tracking-wider text-[var(--eiq-ink)] cursor-pointer"
          >
            <span>Academic &amp; Eligibility Fit</span>
            <ChevronDown
              className={`w-4 h-4 text-[var(--eiq-muted)] transition-transform ${
                openFilterSections.academic ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openFilterSections.academic && (
            <div className="mt-3 space-y-4">
              {/* Eligibility Mode */}
              <div>
                <label className="block text-sm font-medium text-[var(--eiq-muted)] mb-1.5">
                  Eligibility Match Level
                </label>
                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      { id: 'All', label: 'All opportunities' },
                      {
                        id: 'likely_eligible',
                        label: `Eligible for me (${recommendationSummary.eligibleCount})`,
                      },
                      {
                        id: 'needs_checking',
                        label: `More info needed (${recommendationSummary.moreInformationNeededCount})`,
                      },
                      {
                        id: 'not_eligible',
                        label: `Potential mismatch (${recommendationSummary.potentialMismatchCount})`,
                      },
                    ] as Array<{ id: EligibilityFilterMode; label: string }>
                  ).map((opt) => {
                    const active = targetFilters.eligibilityFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onMutate('eligibilityFilter', opt.id)}
                        className={`text-left px-3 py-2 rounded-xl text-sm font-medium border transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                          active
                            ? 'bg-[var(--eiq-soft)] border-[var(--eiq-primary)] text-[var(--eiq-ink)] font-semibold'
                            : 'bg-[var(--eiq-surface)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] hover:border-[var(--eiq-border-strong)]'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        {active && (
                          <CheckCircle2 className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" />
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
                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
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
                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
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
                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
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
                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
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
        <div className="border-b border-[var(--eiq-border)] pb-4">
          <button
            type="button"
            onClick={() =>
              setOpenFilterSections((s) => ({
                ...s,
                attributes: !s.attributes,
              }))
            }
            className="w-full flex items-center justify-between text-left py-1 text-xs font-semibold uppercase tracking-wider text-[var(--eiq-ink)] cursor-pointer"
          >
            <span>Mode, Stipend &amp; Category</span>
            <ChevronDown
              className={`w-4 h-4 text-[var(--eiq-muted)] transition-transform ${
                openFilterSections.attributes ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openFilterSections.attributes && (
            <div className="mt-3 space-y-4">
              {/* Work Mode */}
              <div>
                <span className="block text-sm font-medium text-[var(--eiq-muted)] mb-1.5">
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
                          className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--eiq-soft)] border-[var(--eiq-primary)] text-[var(--eiq-ink)] font-semibold'
                              : 'bg-[var(--eiq-surface)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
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
                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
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
                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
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
            className="w-full flex items-center justify-between text-left py-1 text-xs font-semibold uppercase tracking-wider text-[var(--eiq-ink)] cursor-pointer"
          >
            <span>Deadlines &amp; Source Trust</span>
            <ChevronDown
              className={`w-4 h-4 text-[var(--eiq-muted)] transition-transform ${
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
                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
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
                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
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

              <div className="pt-2 border-t border-[var(--eiq-border)] space-y-3">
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
    <div className="student-journey eiq-discover space-y-6">
      {/* =====================================================================
          5.1 DISCOVERY HEADER & COMPACT PASSPORT CONTEXT BAR
         ===================================================================== */}
      <section className="student-page-heading">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-[var(--eiq-primary)]">
              <GuideSymbol className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Discover</span>
            </div>
            <h1 className="font-display font-bold text-3xl sm:text-5xl text-[var(--eiq-ink)] tracking-tight">
              Find your next opening.
            </h1>
            <p className="text-base sm:text-lg text-[var(--eiq-muted)]">
              Explore by interest, degree or exam.
            </p>
          </div>

          {/* Compact Passport Context Card */}
          <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 lg:min-w-[400px]">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--eiq-ink)]">
                <UserCheck
                  className="w-4 h-4 text-[var(--eiq-primary)] shrink-0"
                  aria-hidden="true"
                />
                <span>Your Passport</span>
                {isProfileIncomplete && (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] text-[var(--color-warning-text)] text-xs font-semibold">
                    Incomplete
                  </span>
                )}
              </div>
              <p className="text-sm text-[var(--eiq-muted)]">
                {profile.degree} ({profile.branch}) · Class of{' '}
                {profile.graduationYear} · {profile.skills.length} skills
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0 whitespace-nowrap"
              onClick={onEditPassport}
            >
              Edit Passport
            </Button>
          </div>
        </div>
      </section>

      {/* =====================================================================
          5.2 SEARCH BAR & QUICK ACTIONS TOOLBAR
         ===================================================================== */}
      <section className="student-search-toolbar eiq-explore-search space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          {/* Search Combobox */}
          <div ref={searchContainerRef} className="relative flex-1">
            <div className="relative flex items-center">
              <Search
                className="w-4 h-4 text-[var(--eiq-muted)] absolute left-4 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                role="combobox"
                aria-expanded={isSearchFocused && suggestions.length > 0}
                aria-controls="radar-search-suggestions"
                aria-label="Search opportunities by title, organization, degree, skill, exam, or acronym"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setIsSearchFocused(true);
                  setActiveSuggestionIndex(-1);
                }}
                onFocus={() => setIsSearchFocused(true)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Try GSoC, NQT, GATE, Python…"
                className="w-full bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-2xl pl-11 pr-10 py-3 text-base text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)]/75 shadow-[var(--eiq-shadow-sm)] focus:outline-none focus:ring-2 focus:ring-[var(--eiq-primary)] focus:border-transparent transition-all"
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
                  className="absolute right-3 p-1 rounded-md text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft-alt)] cursor-pointer"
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
                className="absolute left-0 right-0 top-full mt-2 z-30 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] shadow-[var(--eiq-shadow)] overflow-hidden divide-y divide-[var(--eiq-border)]"
              >
                <div className="px-4 py-2 bg-[var(--eiq-soft-alt)] flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--eiq-muted)]">
                  <span>Related searches &amp; openings</span>
                  <span className="font-mono text-[10px]">
                    ↑↓ to navigate · Enter
                  </span>
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--eiq-border)]/50">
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
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-3 text-sm transition-colors cursor-pointer ${
                          isHighlighted
                            ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)]'
                            : 'text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Search className="w-3.5 h-3.5 text-[var(--eiq-primary)] shrink-0" />
                          <span className="font-medium truncate">
                            {sug.label}
                          </span>
                        </div>
                        <span className="text-xs text-[var(--eiq-muted)] truncate max-w-[40%]">
                          {sug.sublabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Quick Sort & Progressive Filter Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="md"
              className="lg:hidden"
              onClick={() => {
                setMobileDraftFilters(filters);
                setIsMobileFilterOpen(true);
              }}
              iconLeft={
                <SlidersHorizontal className="w-4 h-4 text-[var(--eiq-primary)]" />
              }
            >
              Filters{' '}
              {activeFilterChips.length > 0
                ? `(${activeFilterChips.length})`
                : ''}
            </Button>

            <Button
              variant={isDesktopFiltersOpen ? 'primary' : 'secondary'}
              size="md"
              className="hidden lg:inline-flex"
              aria-expanded={isDesktopFiltersOpen}
              onClick={() => setIsDesktopFiltersOpen((prev) => !prev)}
              iconLeft={
                <SlidersHorizontal className="w-4 h-4" />
              }
            >
              {isDesktopFiltersOpen ? 'Hide Filters' : 'Filters'}{' '}
              {activeFilterChips.length > 0
                ? `(${activeFilterChips.length})`
                : ''}
            </Button>

            {/* Sort Select */}
            <div className="flex items-center gap-2 bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl px-3.5 py-2 min-h-[42px] shadow-[var(--eiq-shadow-sm)]">
              <ArrowUpDown className="w-4 h-4 text-[var(--eiq-muted)] shrink-0" />
              <label htmlFor="radar-sort-select" className="sr-only">
                Sort opportunities
              </label>
              <select
                id="radar-sort-select"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as DiscoverySortOption)
                }
                className="bg-transparent text-sm font-semibold text-[var(--eiq-ink)] focus:outline-none cursor-pointer pr-2"
              >
                <option value="relevance" className="bg-[var(--eiq-surface)]">
                  Sort: Best Relevance
                </option>
                <option
                  value="deadline_soonest"
                  className="bg-[var(--eiq-surface)]"
                >
                  Sort: Closing Soonest
                </option>
                <option
                  value="newest_discovered"
                  className="bg-[var(--eiq-surface)]"
                >
                  Sort: Newest Discovered
                </option>
                <option
                  value="recently_verified"
                  className="bg-[var(--eiq-surface)]"
                >
                  Sort: Recently Verified
                </option>
                <option
                  value="stipend_high_to_low"
                  className="bg-[var(--eiq-surface)]"
                >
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
      {opportunities.length > 0 && <section aria-label="Opportunity category pillars" className="space-y-4">
        <div className="student-category-strip">
          {/* All Pillars Card */}
          <button
            type="button"
            aria-pressed={
              filters.categoryPillar === 'all' && filters.category === 'All'
            }
            onClick={() => {
              updateFilter('categoryPillar', 'all');
              updateFilter('category', 'All');
            }}
            className={`text-left rounded-2xl p-3.5 border transition-colors flex flex-col justify-between gap-2.5 cursor-pointer ${
              filters.categoryPillar === 'all' && filters.category === 'All'
                ? 'bg-[var(--eiq-soft)] border-[var(--eiq-primary)] text-[var(--eiq-ink)]'
                : 'bg-[var(--eiq-surface)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:bg-[var(--eiq-soft-alt)] hover:text-[var(--eiq-ink)]'
            }`}
          >
            <div className="flex items-center justify-between w-full">
              <Layers
                className="w-4 h-4 text-[var(--eiq-primary)]"
                aria-hidden="true"
              />
              <span className="font-mono text-xs font-semibold text-[var(--eiq-ink)] bg-[var(--eiq-canvas)] px-2 py-0.5 rounded-md border border-[var(--eiq-border)] tabular-nums">
                {totalActiveCount}
              </span>
            </div>
            <div className="font-display font-bold text-sm text-[var(--eiq-ink)] leading-snug">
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
                aria-pressed={isSelected}
                onClick={() => {
                  updateFilter(
                    'categoryPillar',
                    isSelected ? 'all' : pillar.id
                  );
                  updateFilter('category', 'All');
                }}
                className={`text-left rounded-2xl p-3.5 border transition-colors flex flex-col justify-between gap-2.5 cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--eiq-soft)] border-[var(--eiq-primary)] text-[var(--eiq-ink)]'
                    : 'bg-[var(--eiq-surface)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:bg-[var(--eiq-soft-alt)] hover:text-[var(--eiq-ink)]'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <Icon
                    className={`w-4 h-4 ${
                      isSelected
                        ? 'text-[var(--eiq-primary)]'
                        : 'text-[var(--eiq-blue)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-mono text-xs font-semibold text-[var(--eiq-ink)] bg-[var(--eiq-canvas)] px-2 py-0.5 rounded-md border border-[var(--eiq-border)] tabular-nums">
                    {count}
                  </span>
                </div>
                <div className="font-display font-bold text-sm text-[var(--eiq-ink)] leading-snug">
                  {pillar.shortTitle}
                </div>
              </button>
            );
          })}
        </div>

        {/* CONSOLIDATED DISCOVERY STATUS & QUICK-VIEW STRIP (PROGRESSIVE DISCLOSURE) */}
        <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 space-y-3 shadow-[var(--eiq-shadow-sm)]">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--eiq-muted)] min-w-0">
              <span>
                Showing{' '}
                <strong className="font-mono font-bold text-[var(--eiq-ink)]">
                  {sortedResults.length}
                </strong>{' '}
                of{' '}
                <span className="font-mono text-[var(--eiq-ink)]">
                  {totalActiveCount}
                </span>{' '}
                published
              </span>

              <div className="flex flex-wrap items-center gap-1 bg-[var(--eiq-canvas)] p-1 rounded-xl border border-[var(--eiq-border)]">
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
                  className={`px-3 py-1 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    filters.eligibilityFilter === 'All' &&
                    filters.deadlineWindow === 'All' &&
                    !filters.onlyNewlyDiscovered &&
                    !filters.onlySaved
                      ? 'bg-[var(--eiq-soft)] text-[var(--eiq-ink)] font-semibold'
                      : 'text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                  }`}
                >
                  All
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
                  className={`px-3 py-1 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    filters.eligibilityFilter === 'likely_eligible'
                      ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] font-semibold'
                      : 'text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                  }`}
                >
                  Eligible ({recommendationSummary.eligibleCount})
                </button>
                <button
                  type="button"
                  onClick={() => updateFilter('onlySaved', !filters.onlySaved)}
                  className={`px-3 py-1 rounded-lg text-sm font-medium transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    filters.onlySaved
                      ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] font-semibold'
                      : 'text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Saved ({applications.length})</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold min-w-0">
              <button
                type="button"
                aria-expanded={showSecondaryViews}
                onClick={() => setShowSecondaryViews((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-[var(--eiq-muted)] hover:text-[var(--eiq-primary)] transition-colors cursor-pointer"
              >
                <span>{showSecondaryViews ? 'Fewer views' : 'More match views'}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showSecondaryViews ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => setShowDiagnosticsDrawer((v) => !v)}
                className="font-mono text-[var(--eiq-muted)] hover:text-[var(--eiq-primary)] transition-colors cursor-pointer whitespace-nowrap"
              >
                {showDiagnosticsDrawer ? 'Hide Ranking Trace' : 'Ranking Info'}
              </button>

              {recommendationSummary.profileCompletenessMessage && (
                <button
                  type="button"
                  onClick={onEditPassport}
                  className="text-left text-[var(--eiq-primary)] hover:underline cursor-pointer min-w-0"
                >
                  {recommendationSummary.profileCompletenessMessage} →
                </button>
              )}
            </div>
          </div>

          {showSecondaryViews && (
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--eiq-border)]">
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
                className="px-3 py-1.5 rounded-xl text-sm font-medium border bg-[var(--eiq-canvas)] border-[var(--eiq-border)] text-[var(--eiq-blue)] hover:border-[var(--eiq-blue)]/50 transition-colors cursor-pointer"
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
                className={`px-3 py-1.5 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                  filters.eligibilityFilter === 'needs_checking'
                    ? 'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)] text-[var(--color-warning-text)] font-semibold'
                    : 'bg-[var(--eiq-canvas)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                }`}
              >
                More info needed ({recommendationSummary.moreInformationNeededCount})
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
                className={`px-3 py-1.5 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                  filters.eligibilityFilter === 'not_eligible'
                    ? 'bg-[var(--color-error-bg)] border-[var(--color-error-border)] text-[var(--color-error)] font-semibold'
                    : 'bg-[var(--eiq-canvas)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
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
                className={`px-3 py-1.5 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                  filters.onlyNewlyDiscovered
                    ? 'bg-[var(--eiq-soft)] border-[var(--eiq-primary)] text-[var(--eiq-primary)] font-semibold'
                    : 'bg-[var(--eiq-canvas)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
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
                className={`px-3 py-1.5 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${
                  filters.deadlineWindow === 'within_30d' &&
                  sortBy === 'deadline_soonest'
                    ? 'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)] text-[var(--color-warning-text)] font-semibold'
                    : 'bg-[var(--eiq-canvas)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                }`}
              >
                Closing soon ({recommendationSummary.closingSoonEligibleCount} eligible)
              </button>
            </div>
          )}
        </div>
      </section>}

      {toastFeedback && (
        <InlineAlert
          variant="info"
          message={toastFeedback}
          onDismiss={() => setToastFeedback(null)}
        />
      )}

      {/* =====================================================================
          5.4 & 5.6 MAIN WORKSPACE: PROGRESSIVE SIDEBAR FILTERS + 2-COLUMN GRID
         ===================================================================== */}
      <div className="flex flex-col lg:flex-row items-start gap-6">
        {/* COLLAPSIBLE DESKTOP FILTER SIDEBAR */}
        {isDesktopFiltersOpen && (
          <aside
            aria-label="Opportunity filters"
            className="student-filter-sidebar hidden lg:block w-[280px] shrink-0 space-y-4 sticky top-24"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--eiq-border)]">
              <div className="flex items-center gap-2">
                <Filter
                  className="w-4 h-4 text-[var(--eiq-primary)]"
                  aria-hidden="true"
                />
                <h2 className="font-display font-bold text-base text-[var(--eiq-ink)]">
                  Refine Feed
                </h2>
              </div>
              {activeFilterChips.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleClearAllFilters(false)}
                  className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset ({activeFilterChips.length})
                </button>
              )}
            </div>

            {renderFilterControls(filters, updateFilter)}

            {/* Saved Search Presets */}
            <div className="pt-4 border-t border-[var(--eiq-border)] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--eiq-muted)]">
                  Saved Presets
                </span>
                <button
                  type="button"
                  onClick={() => setShowSavePresetInput((v) => !v)}
                  className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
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
                    className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)]/70"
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
                <p className="text-xs text-[var(--eiq-muted)]">
                  Save frequent filter combinations for 1-click access.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {savedSearches.map((preset) => (
                    <div
                      key={preset.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFilters(preset.filters);
                          setSortBy(preset.sortBy);
                          setSearchInput(preset.filters.query);
                        }}
                        className="text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] font-medium truncate text-left cursor-pointer"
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
                        className="text-[var(--eiq-muted)] hover:text-[var(--color-error)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {hiddenOpportunityIds.length > 0 && (
                <div className="pt-2 border-t border-[var(--eiq-border)] flex items-center justify-between text-xs text-[var(--eiq-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <EyeOff className="w-3.5 h-3.5" />
                    {hiddenOpportunityIds.length} hidden
                  </span>
                  <button
                    type="button"
                    onClick={() => setHiddenOpportunityIds([])}
                    className="text-[var(--eiq-primary)] hover:underline font-medium cursor-pointer"
                  >
                    Restore all
                  </button>
                </div>
              )}
            </div>
          </aside>
        )}

        {/* OPPORTUNITY FEED COLUMN */}
        <div className="flex-1 min-w-0 space-y-5 w-full">
          {/* Incomplete Profile Notice when sorting by Relevance */}
          {sortBy === 'relevance' && isProfileIncomplete && (
            <div className="rounded-xl border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="text-[var(--color-warning-text)]">
                <strong>Personalization is limited until your profile is complete:</strong>{' '}
                Best Relevance ranking uses your degree, branch, graduation year, and skills. Missing fields are not penalized.
              </span>
              <button
                type="button"
                onClick={onEditPassport}
                className="font-semibold text-[var(--eiq-primary)] hover:underline shrink-0 cursor-pointer"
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
                  className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 min-h-[38px] rounded-lg bg-[var(--eiq-soft)] border border-[var(--eiq-border-strong)] text-xs font-medium text-[var(--eiq-ink)]"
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
                    className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-md text-[var(--eiq-muted)] hover:text-[var(--color-error)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => handleClearAllFilters(false)}
                className="min-h-[38px] inline-flex items-center text-xs font-semibold text-[var(--eiq-primary)] hover:underline px-2.5 py-1 cursor-pointer"
              >
                Clear all
              </button>
            </div>
          )}

          {/* Optional Ranking Trace Inspector */}
          {showDiagnosticsDrawer && (
            <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 space-y-3 text-xs shadow-[var(--eiq-shadow-sm)]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-[var(--eiq-ink)]">
                  Deterministic Ranking &amp; Eligibility Trace
                </span>
                <button
                  type="button"
                  onClick={() => setShowDiagnosticsDrawer(false)}
                  className="min-h-[38px] px-2.5 text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="sm:hidden space-y-2.5">
                {sortedResults.slice(0, 6).map((item) => (
                  <div
                    key={item.opp.id}
                    className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3 space-y-1.5"
                  >
                    <div className="font-semibold text-[var(--eiq-ink)]">
                      {item.opp.title}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--eiq-primary)]">
                      Score {item.searchMatch.score} (Elig +{item.searchMatch.eligibilityScoreBoost}, Urg +{item.searchMatch.urgencyScoreBoost})
                    </div>
                    <div className="text-[11px] text-[var(--eiq-muted)]">
                      {item.searchMatch.matchedFields.join(', ') || 'Baseline feed'}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--eiq-muted)]">
                      {item.eligibility.status} · {item.opp.deadline}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <caption className="sr-only">
                    Search ranking diagnostics for top matched opportunities
                  </caption>
                  <thead>
                    <tr className="border-b border-[var(--eiq-border)] text-[var(--eiq-muted)]">
                      <th scope="col" className="py-2 pr-3">Opportunity</th>
                      <th scope="col" className="py-2 px-3">Rank Score</th>
                      <th scope="col" className="py-2 px-3">Matched Fields</th>
                      <th scope="col" className="py-2 pl-3">Status &amp; Deadline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--eiq-border)]/60">
                    {sortedResults.slice(0, 6).map((item) => (
                      <tr key={item.opp.id}>
                        <td className="py-2 pr-3 font-medium text-[var(--eiq-ink)]">
                          {item.opp.title}
                        </td>
                        <td className="py-2 px-3 font-mono text-[var(--eiq-primary)]">
                          {item.searchMatch.score} (Elig +
                          {item.searchMatch.eligibilityScoreBoost}, Urg +
                          {item.searchMatch.urgencyScoreBoost})
                        </td>
                        <td className="py-2 px-3 text-[var(--eiq-muted)]">
                          {item.searchMatch.matchedFields.join(', ') ||
                            'Baseline feed'}
                        </td>
                        <td className="py-2 pl-3 font-mono text-[var(--eiq-muted)]">
                          {item.eligibility.status} · {item.opp.deadline}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Non-blocking freshness & background refresh bar */}
          {opportunities.length > 0 &&
            (isCatalogueRefreshing || catalogueError || isOffline) && (
              <RefreshFreshnessBar
                isRefreshing={isCatalogueRefreshing}
                isOffline={isOffline}
                errorMessage={catalogueError}
                lastUpdatedAt={catalogueLastUpdatedAt}
                onRefresh={onRetryCatalogue}
                label="Openings"
              />
            )}

          {!isCatalogueLoading && !sortedResults.length && relatedGuides.length>0 && (
        <aside className="rounded-2xl border border-violet-400/30 bg-violet-400/5 p-4">
          <h3 className="font-semibold">Related guides</h3>
          <p className="text-sm text-[var(--eiq-muted)]">Explore these paths while you look for an open application.</p>
          <div className="mt-3 flex flex-wrap gap-2">{relatedGuides.map(g=>
            <a key={g.slug} className="rounded-xl border border-violet-400/40 px-3 py-2 text-sm font-semibold text-[var(--eiq-primary)] hover:bg-[var(--eiq-soft)]" href={'/programs/'+g.slug}>{g.label} ↗</a>
          )}</div>
        </aside>
      )}
      {/* 5.6 OPPORTUNITY CARDS GRID (2-COLUMN DESKTOP, 1-COLUMN MOBILE) */}
          {isCatalogueLoading && opportunities.length === 0 ? (
            <ExperienceState
              kind="loading"
              variant="section"
              headingLevel="h3"
              skeleton="cards"
              skeletonCount={4}
              testId="discovery-catalogue-loading"
              title="Searching openings"
              description="Fetching live published opportunities, deadlines, and eligibility rules."
            />
          ) : (isOffline || catalogueError) && opportunities.length === 0 ? (
            <ExperienceState
              kind={isOffline ? 'offline' : 'unavailable'}
              variant="section"
              headingLevel="h3"
              testId="discovery-catalogue-unavailable"
              title={
                isOffline
                  ? 'You appear to be offline'
                  : 'Couldn’t load openings'
              }
              description={sanitizeUserFacingError(
                catalogueError,
                'Authoritative opportunity storage could not be reached right now. Synthetic records are never shown.'
              )}
              onRetry={onRetryCatalogue}
              retryLabel="Retry catalogue"
              secondaryActionHref="/programs"
              secondaryActionLabel="Browse recurring programs"
            />
          ) : sortedResults.length === 0 ? (
            <ExperienceState
              kind={
                filters.query.trim() || activeFilterChips.length > 0
                  ? 'no-search-results'
                  : 'empty'
              }
              variant="section"
              headingLevel="h3"
              title={
                filters.query.trim()
                  ? `No opportunities found for "${filters.query.trim()}"`
                  : totalActiveCount === 0 && activeFilterChips.length === 0
                    ? 'No published opportunities available right now'
                    : 'No opportunities match this exact filter combination'
              }
              description={
                filters.query.trim()
                  ? 'Try clearing your search query, checking spelling variations, or broadening active filters.'
                  : totalActiveCount === 0 && activeFilterChips.length === 0
                    ? 'The verified public catalogue currently has no active published openings. Check back soon or explore recurring annual programs.'
                    : 'Try broadening one of your active filters or switching to a wider deadline window.'
              }
              onSecondaryAction={
                filters.query.trim()
                  ? () => {
                      setSearchInput('');
                      updateFilter('query', '');
                    }
                  : activeFilterChips.length > 0
                    ? () => handleClearAllFilters(true)
                    : undefined
              }
              secondaryActionLabel={
                filters.query.trim()
                  ? 'Clear search'
                  : activeFilterChips.length > 0
                    ? `Clear active filters (${activeFilterChips.length})`
                    : undefined
              }
              actionHref={
                totalActiveCount === 0 && activeFilterChips.length === 0
                  ? '/programs'
                  : undefined
              }
              actionLabel={
                totalActiveCount === 0 && activeFilterChips.length === 0
                  ? 'Browse recurring programs'
                  : undefined
              }
            >
              {(filters.query.trim() || activeFilterChips.length > 0) && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleClearAllFilters(false)}
                >
                  Return to full Opportunity Radar
                </Button>
              )}
            </ExperienceState>
          ) : (
            <>
              <div className="eiq-results-grid">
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
                <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-[var(--eiq-shadow-sm)]">
                  <span className="text-xs text-[var(--eiq-muted)]">
                    Showing{' '}
                    <strong className="font-mono text-[var(--eiq-ink)]">
                      {visibleResults.length}
                    </strong>{' '}
                    of{' '}
                    <strong className="font-mono text-[var(--eiq-ink)]">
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

          <div className="sticky bottom-0 z-10 -mx-4 px-4 sm:-mx-6 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-[var(--eiq-surface)]/95 backdrop-blur border-t border-[var(--eiq-border)] flex flex-wrap items-center justify-between gap-2.5">
            <Button
              variant="ghost"
              size="md"
              className="!min-h-[44px]"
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
            <div className="flex items-center gap-2 ml-auto">
              <Button
                variant="outline"
                size="md"
                className="!min-h-[44px]"
                onClick={() => setIsMobileFilterOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                className="!min-h-[44px]"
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
