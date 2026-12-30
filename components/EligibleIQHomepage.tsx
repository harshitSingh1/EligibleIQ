'use client';
import OpportunityBadge from '@/components/ui/OpportunityBadge';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Search,
  Bookmark,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
} from 'lucide-react';
import {
  type OpportunityRecord,
  type StudentProfile,
  type ApplicationStage,
  evaluateEligibility,
  getDeadlineMetrics,
} from '@/lib/opportunities-data';
import { CATEGORY_PILLARS } from '@/lib/discovery/category-config';
import type { CategoryPillarId } from '@/lib/discovery/discovery-types';
import { generateSearchSuggestions } from '@/lib/discovery/search';
import { isLivePublicRecord, VERIFIED_STATUSES } from '@/lib/catalogue/records';
import MatchHero from './home/MatchHero';
import ExperienceState, {
  RefreshFreshnessBar,
} from './ExperienceState';

export function selectCuratedHomepageOpportunities(
  opportunities: OpportunityRecord[],
  limit = 4,
  referenceDate?: Date | string
): OpportunityRecord[] {
  const seenKeys = new Set<string>();
  const validPublished = opportunities.filter((opp, idx) => {
    if (
      opp.status !== 'published' ||
      opp.isDemoData ||
      !opp.officialUrl ||
      opp.officialUrl.trim().length === 0
    ) {
      return false;
    }
    const dedupKey = opp.id || opp.slug || `${opp.title}-${idx}`;
    if (seenKeys.has(dedupKey)) return false;
    seenKeys.add(dedupKey);
    return true;
  });

  // Prioritize non-expired opportunities sorted by deadline proximity
  const withDeadlineEval = validPublished.map((opp) => ({
    opp,
    metrics: getDeadlineMetrics(opp.deadline, referenceDate),
  }));

  const activeFirst = withDeadlineEval.sort((a, b) => {
    const aExpired = a.metrics.isExpired ? 1 : 0;
    const bExpired = b.metrics.isExpired ? 1 : 0;
    if (aExpired !== bExpired) return aExpired - bExpired;

    const aDays = a.metrics.daysRemaining ?? 999;
    const bDays = b.metrics.daysRemaining ?? 999;
    return aDays - bDays;
  });

  return activeFirst
    .filter((item) => !item.metrics.isExpired)
    .slice(0, limit)
    .map((item) => item.opp);
}

export function derivePillarOpportunityCounts(
  opportunities: OpportunityRecord[]
): Record<Exclude<CategoryPillarId, 'all'>, number> {
  const counts: Record<Exclude<CategoryPillarId, 'all'>, number> = {
    career_experience: 0,
    financial_aid: 0,
    academic_research: 0,
    competitions_challenges: 0,
    government_exams: 0,
  };

  for (const opp of opportunities) {
    if (opp.status !== 'published' || opp.isDemoData) continue;
    for (const pillar of CATEGORY_PILLARS) {
      if (pillar.id === 'all') continue;
      if (pillar.categories.includes(opp.category)) {
        counts[pillar.id] = (counts[pillar.id] || 0) + 1;
      }
    }
  }

  return counts;
}

export interface EligibleIQHomepageProps {
  searchListings?: OpportunityRecord[];
  onSearchFocus?: () => void;
  searchLoading?: boolean;
  searchFailed?: boolean;
  guest?: boolean;
  opportunities: OpportunityRecord[];
  isCatalogueLoading?: boolean;
  isCatalogueRefreshing?: boolean;
  catalogueLastUpdatedAt?: string | null;
  catalogueError?: string | null;
  isOffline?: boolean;
  onRetryCatalogue?: () => void;
  profile: StudentProfile;
  getAppStage: (oppId: string) => ApplicationStage | undefined;
  onUpdateStage: (oppId: string, stage: ApplicationStage | 'Remove') => void;
  onInspectOpportunity: (oppId: string) => void;
  onExploreOpportunities: (query?: string) => void;
  onSelectPillar: (pillar: Exclude<CategoryPillarId, 'all'>) => void;
  onOpenPassport: () => void;
  onOpenTracker: () => void;
  onOpenCollections: () => void;
  onOpenDashboard?: () => void;
}

export type MaukaLoopHomepageProps = EligibleIQHomepageProps;

function CategoryDimensionalArt({
  pillar,
}: {
  pillar: Exclude<CategoryPillarId, 'all'>;
}) {
  switch (pillar) {
    case 'career_experience':
      return (
        <svg
          viewBox="0 0 220 180"
          className="uh-dim-svg"
          focusable="false"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="uh-career-step" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fffcf8" />
              <stop offset="55%" stopColor="#d9ccff" />
              <stop offset="100%" stopColor="#5835dc" />
            </linearGradient>
            <linearGradient id="uh-career-ring" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#5835dc" />
              <stop offset="60%" stopColor="#68c7ff" />
              <stop offset="100%" stopColor="#ff6686" />
            </linearGradient>
          </defs>
          <ellipse
            cx="122"
            cy="88"
            rx="78"
            ry="34"
            transform="rotate(-24 122 88)"
            fill="none"
            stroke="url(#uh-career-ring)"
            strokeWidth="5"
            opacity="0.72"
          />
          {/* Step 1 isometric block */}
          <polygon
            points="38,128 74,110 104,125 68,143"
            fill="#fffcf8"
            stroke="#5835dc"
            strokeWidth="2"
          />
          <polygon
            points="38,128 68,143 68,160 38,145"
            fill="#d9ccff"
            stroke="#5835dc"
            strokeWidth="2"
          />
          <polygon
            points="68,143 104,125 104,142 68,160"
            fill="#a78bff"
            stroke="#5835dc"
            strokeWidth="2"
          />
          {/* Step 2 isometric block */}
          <polygon
            points="78,98 118,78 148,93 108,113"
            fill="#fffcf8"
            stroke="#5835dc"
            strokeWidth="2"
          />
          <polygon
            points="78,98 108,113 108,136 78,121"
            fill="#d9ccff"
            stroke="#5835dc"
            strokeWidth="2"
          />
          <polygon
            points="108,113 148,93 148,116 108,136"
            fill="url(#uh-career-step)"
            stroke="#5835dc"
            strokeWidth="2"
          />
          {/* Step 3 summit portal */}
          <polygon
            points="122,64 166,42 196,57 152,79"
            fill="#fffcf8"
            stroke="#5835dc"
            strokeWidth="2.2"
          />
          <polygon
            points="122,64 152,79 152,108 122,93"
            fill="#a78bff"
            stroke="#5835dc"
            strokeWidth="2.2"
          />
          <polygon
            points="152,79 196,57 196,86 152,108"
            fill="#5835dc"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <circle cx="174" cy="34" r="9" fill="#ff6686" />
          <circle cx="54" cy="84" r="6" fill="#68c7ff" />
        </svg>
      );
    case 'financial_aid':
      return (
        <svg
          viewBox="0 0 220 180"
          className="uh-dim-svg"
          focusable="false"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="uh-aid-prism" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fffcf8" />
              <stop offset="48%" stopColor="#ff6686" />
              <stop offset="100%" stopColor="#5835dc" />
            </linearGradient>
          </defs>
          <ellipse
            cx="124"
            cy="118"
            rx="72"
            ry="24"
            fill="none"
            stroke="#5835dc"
            strokeWidth="2.5"
            strokeDasharray="5 7"
            opacity="0.55"
          />
          <ellipse
            cx="124"
            cy="104"
            rx="56"
            ry="19"
            fill="none"
            stroke="#ff6686"
            strokeWidth="4"
            opacity="0.75"
          />
          {/* Dimensional octahedron / scholarship prism */}
          <polygon
            points="124,20 78,84 124,104"
            fill="#fffcf8"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <polygon
            points="124,20 170,84 124,104"
            fill="url(#uh-aid-prism)"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <polygon
            points="78,84 124,104 124,148"
            fill="#ffd5e4"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <polygon
            points="170,84 124,104 124,148"
            fill="#5835dc"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <circle cx="176" cy="40" r="8" fill="#68c7ff" />
          <circle cx="68" cy="48" r="6" fill="#5835dc" />
        </svg>
      );
    case 'competitions_challenges':
      return (
        <svg
          viewBox="0 0 220 180"
          className="uh-dim-svg"
          focusable="false"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="uh-code-cube" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fffcf8" />
              <stop offset="50%" stopColor="#68c7ff" />
              <stop offset="100%" stopColor="#5835dc" />
            </linearGradient>
          </defs>
          <path
            d="M46 122 C84 54, 152 136, 188 54"
            fill="none"
            stroke="#5835dc"
            strokeWidth="4"
            strokeLinecap="round"
          />
          {/* Left node cube */}
          <polygon
            points="44,82 74,66 104,82 74,98"
            fill="#fffcf8"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <polygon
            points="44,82 74,98 74,130 44,114"
            fill="#a4dfff"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <polygon
            points="74,98 104,82 104,114 74,130"
            fill="#5835dc"
            stroke="#5030D5"
            strokeWidth="2"
          />
          {/* Right interlocked cube */}
          <polygon
            points="114,52 148,34 182,52 148,70"
            fill="#fffcf8"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <polygon
            points="114,52 148,70 148,106 114,88"
            fill="#d9ccff"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <polygon
            points="148,70 182,52 182,88 148,106"
            fill="url(#uh-code-cube)"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <circle cx="104" cy="82" r="7" fill="#ff6686" />
          <circle cx="184" cy="116" r="8" fill="#5835dc" />
        </svg>
      );
    case 'academic_research':
      return (
        <svg
          viewBox="0 0 220 180"
          className="uh-dim-svg"
          focusable="false"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="uh-res-core" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#fffcf8" />
              <stop offset="45%" stopColor="#a78bff" />
              <stop offset="100%" stopColor="#5835dc" />
            </radialGradient>
          </defs>
          <ellipse
            cx="126"
            cy="90"
            rx="76"
            ry="28"
            transform="rotate(-28 126 90)"
            fill="none"
            stroke="#5835dc"
            strokeWidth="3.5"
          />
          <ellipse
            cx="126"
            cy="90"
            rx="76"
            ry="28"
            transform="rotate(32 126 90)"
            fill="none"
            stroke="#68c7ff"
            strokeWidth="3.5"
          />
          <ellipse
            cx="126"
            cy="90"
            rx="26"
            ry="68"
            transform="rotate(8 126 90)"
            fill="none"
            stroke="#ff6686"
            strokeWidth="2.5"
            strokeDasharray="4 6"
          />
          <circle
            cx="126"
            cy="90"
            r="28"
            fill="url(#uh-res-core)"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <circle cx="64" cy="122" r="7" fill="#ff6686" />
          <circle cx="184" cy="58" r="8" fill="#68c7ff" />
          <circle cx="144" cy="28" r="6" fill="#5835dc" />
        </svg>
      );
    case 'government_exams':
      return (
        <svg
          viewBox="0 0 220 180"
          className="uh-dim-svg"
          focusable="false"
          aria-hidden="true"
        >
          <ellipse
            cx="124"
            cy="138"
            rx="74"
            ry="18"
            fill="#d9ccff"
            opacity="0.55"
          />
          {/* Dimensional civic colonnade & dome */}
          <path
            d="M74 78 A50 46 0 0 1 174 78 Z"
            fill="#d9ccff"
            stroke="#5030D5"
            strokeWidth="2.2"
          />
          <path
            d="M92 78 A32 32 0 0 1 156 78 Z"
            fill="#5835dc"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <circle cx="124" cy="24" r="6" fill="#ff6686" />
          <rect
            x="64"
            y="76"
            width="120"
            height="10"
            rx="5"
            fill="#fffcf8"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <rect
            x="76"
            y="86"
            width="16"
            height="44"
            rx="4"
            fill="#fffcf8"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <rect
            x="116"
            y="86"
            width="16"
            height="44"
            rx="4"
            fill="#e4d8ff"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <rect
            x="156"
            y="86"
            width="16"
            height="44"
            rx="4"
            fill="#5835dc"
            stroke="#5030D5"
            strokeWidth="2"
          />
          <rect
            x="56"
            y="130"
            width="136"
            height="12"
            rx="6"
            fill="#5030D5"
          />
        </svg>
      );
  }
}

function PathwayDimensionalArt({
  tone,
}: {
  tone: 'iris' | 'sun' | 'blue' | 'rose';
}) {
  switch (tone) {
    case 'iris':
      return (
        <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true" focusable="false">
          <circle cx="17" cy="17" r="7" fill="#d9ccff" stroke="#5030D5" strokeWidth="2.2" />
          <circle cx="31" cy="31" r="7" fill="#643CFF" stroke="#5030D5" strokeWidth="2.2" />
          <path d="M22 22L26 26" stroke="#5030D5" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="33" cy="15" r="4" fill="#FF527D" />
        </svg>
      );
    case 'sun':
      return (
        <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true" focusable="false">
          <rect x="8" y="10" width="24" height="28" rx="6" fill="#fffcf8" stroke="#9A4A04" strokeWidth="2.2" />
          <path d="M14 19h12M14 25h9" stroke="#9A4A04" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="33" cy="31" r="8" fill="#FFC857" stroke="#9A4A04" strokeWidth="2.2" />
          <path d="M30 31l2 2 4-4" fill="none" stroke="#18152C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'blue':
      return (
        <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true" focusable="false">
          <path d="M10 18L24 10L38 18V20H10V18Z" fill="#DCEBFF" stroke="#2563EB" strokeWidth="2.2" strokeLinejoin="round" />
          <rect x="14" y="20" width="4" height="13" rx="1.5" fill="#fffcf8" stroke="#2563EB" strokeWidth="1.8" />
          <rect x="22" y="20" width="4" height="13" rx="1.5" fill="#80B7FF" stroke="#2563EB" strokeWidth="1.8" />
          <rect x="30" y="20" width="4" height="13" rx="1.5" fill="#4263FF" stroke="#2563EB" strokeWidth="1.8" />
          <rect x="9" y="33" width="30" height="5" rx="2.5" fill="#4263FF" />
        </svg>
      );
    case 'rose':
      return (
        <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true" focusable="false">
          <polygon points="24,8 38,16 38,32 24,40 10,32 10,16" fill="#FFE2EC" stroke="#D92652" strokeWidth="2.2" strokeLinejoin="round" />
          <polygon points="24,8 38,16 24,24 10,16" fill="#fffcf8" stroke="#D92652" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="24,24 38,16 38,32 24,40" fill="#FF527D" stroke="#D92652" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      );
  }
}

const categories = [
  {
    label: 'Jobs & internships',
    detail: 'Make your first move',
    pillar: 'career_experience',
    tone: 'violet',
  },
  {
    label: 'Scholarships',
    detail: 'Fund your ambition',
    pillar: 'financial_aid',
    tone: 'coral',
  },
  {
    label: 'Hackathons & open source',
    detail: 'Build something real',
    pillar: 'competitions_challenges',
    tone: 'blue',
  },
  {
    label: 'Research & fellowships',
    detail: 'Go beyond the classroom',
    pillar: 'academic_research',
    tone: 'lilac',
  },
  {
    label: 'Government opportunities',
    detail: 'Explore public service',
    pillar: 'government_exams',
    tone: 'ivory',
  },
] as const;

const journey = ['Discover', 'Saved', 'Applied', 'Assessment', 'Outcome'];

export function EligibleIQHomepage({
  searchListings, onSearchFocus, searchLoading, searchFailed,
  opportunities,
  isCatalogueLoading = false,
  isCatalogueRefreshing = false,
  catalogueLastUpdatedAt = null,
  catalogueError = null,
  isOffline = false,
  onRetryCatalogue,
  profile,
  getAppStage,
  onUpdateStage,
  onInspectOpportunity,
  onExploreOpportunities,
  onSelectPillar,
  onOpenPassport,
  onOpenTracker,
  onOpenCollections,
}: EligibleIQHomepageProps) {
  const [query, setQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const [degree, setDegree] = useState('unknown');
  const [branch, setBranch] = useState('unknown');
  const [year, setYear] = useState('unknown');
  const [skills, setSkills] = useState('unknown');
  const [deadlineScenario, setDeadlineScenario] = useState<
    'standard' | 'changed'
  >('standard');
  const [step, setStep] = useState(0);

  const records = React.useMemo(
    () =>
      opportunities.filter(
        (o) =>
          isLivePublicRecord(o) &&
          VERIFIED_STATUSES.some((v) => v === o.verificationStatus) &&
          Boolean(
            o.lastVerifiedAt && Number.isFinite(Date.parse(o.lastVerifiedAt))
          )
      ),
    [opportunities]
  );

  useEffect(()=>{
    if(isSearchOpen && activeSuggestionIdx>=0) document.getElementById('hero-option-'+activeSuggestionIdx)?.scrollIntoView({block:'nearest'});
  },[isSearchOpen,activeSuggestionIdx]);

  const heroSuggestions = useMemo(() => {
    if (!isSearchOpen) return [];
    const term = pageTerm(query);
    const pages = shortcuts.filter(p => !term || p.terms.some(t => t.includes(term)));
    const results = generateSearchSuggestions(searchListings ?? records, query, 7 - pages.length);
    return [...pages, ...results];
  },
    [isSearchOpen, searchListings, records, query]
  );

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (
        searchWrapRef.current &&
        !searchWrapRef.current.contains(event.target as Node)
      ) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const previews = React.useMemo(
    () => selectCuratedHomepageOpportunities(records.length ? records :
      (searchListings ?? []).filter(o => o.createdBy === 'employer-feed'), 4),
    [records, searchListings]
  );


  const exampleEvaluation = React.useMemo(() => {
    if (
      degree === 'other' ||
      branch === 'other' ||
      year === 'other' ||
      skills === 'no'
    ) {
      return {
        status: 'Requirements not met',
        detail:
          'One or more sample criteria (degree, branch, graduation year, or Python) do not match.',
      };
    }
    if (
      degree === 'unknown' &&
      branch === 'unknown' &&
      year === 'unknown' &&
      skills === 'unknown'
    ) {
      return {
        status: 'Not evaluated',
        detail:
          'Select degree, branch, graduation year, and Python above to test deterministic matching.',
      };
    }
    if (
      degree === 'unknown' ||
      branch === 'unknown' ||
      year === 'unknown' ||
      skills === 'unknown'
    ) {
      return {
        status: 'Needs more information',
        detail:
          'Complete the remaining fields so all four sample requirements can be verified.',
      };
    }
    if (branch === 'core') {
      return {
        status: 'Check branch criteria',
        detail:
          'Engineering degree, 2027 graduation, and Python match. Confirm whether core branches are included in the official notice.',
      };
    }
    return {
      status: 'Eligible',
      detail:
        'All four sample requirements match: Engineering degree, CS or circuit branch, 2027 graduation, and Python.',
    };
  }, [degree, branch, year, skills]);

  const timelineSteps =
    deadlineScenario === 'changed'
      ? [
          {
            title: 'Opening announced',
            detail: 'Initial official notice recorded',
          },
          {
            title: 'Official date change',
            detail: 'Source revises closing window',
          },
          {
            title: 'Revised deadline',
            detail: 'Prior closing date superseded',
          },
          {
            title: 'Reminders updated',
            detail: 'Tracker follows official revision',
          },
        ]
      : [
          {
            title: 'Opening announced',
            detail: 'Check official notice',
          },
          {
            title: 'Application window',
            detail: 'Prepare and apply',
          },
          {
            title: 'Deadline',
            detail: 'Confirm final date',
          },
          {
            title: 'Next cycle',
            detail: 'Wait for official announcement',
          },
        ];

  return (
    <div className="universe-home" style={{gridTemplateColumns:"minmax(0, 1fr)"}}>
      <MatchHero onMatch={onOpenPassport} onExplore={()=>onExploreOpportunities()}>
          <div ref={searchWrapRef} className="uh-search-wrap" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)){setIsSearchOpen(false);setActiveSuggestionIdx(-1)}}}>
            <form
              className="uh-search"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  isSearchOpen &&
                  activeSuggestionIdx >= 0 &&
                  activeSuggestionIdx < heroSuggestions.length
                ) {
                  const chosen = heroSuggestions[activeSuggestionIdx];
                  setIsSearchOpen(false);
                  if (chosen.type === 'shortcut') window.location.assign(chosen.href);
                  else if (chosen.type === 'opportunity' && chosen.opportunityId) {
                    onInspectOpportunity(chosen.opportunityId);
                  } else {
                    onExploreOpportunities(chosen.queryValue);
                  }
                  return;
                }
                setIsSearchOpen(false);
                const page = shortcuts.find(p => p.terms.some(term => term === pageTerm(query)));
                if (page) window.location.assign(page.href);
                else onExploreOpportunities(query.trim());
              }}
            >
              <Search size={20} aria-hidden="true" />
              <input
                role="combobox"
                aria-expanded={isSearchOpen && heroSuggestions.length > 0}
                aria-controls="uh-hero-search-listbox"
                aria-label="Search opportunities by exam, degree, acronym, company, or skill"
                placeholder="Try remote software internships"
                autoComplete="off"
                aria-autocomplete="list"
                aria-activedescendant={isSearchOpen && heroSuggestions[activeSuggestionIdx] ? 'hero-option-'+activeSuggestionIdx : undefined}
                value={query}
                maxLength={120}
                onFocus={() => {onSearchFocus?.();setIsSearchOpen(true)}}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setIsSearchOpen(true);
                  setActiveSuggestionIdx(-1);
                }}
                onKeyDown={(e) => {
                  if (!isSearchOpen || heroSuggestions.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveSuggestionIdx((prev) =>
                      prev < heroSuggestions.length - 1 ? prev + 1 : 0
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveSuggestionIdx((prev) =>
                      prev > 0 ? prev - 1 : heroSuggestions.length - 1
                    );
                  } else if (e.key === 'Escape') {
                    setIsSearchOpen(false);
                    setActiveSuggestionIdx(-1);
                  }
                }}
              />
              <button type="submit" aria-label="Search">
                <ArrowRight size={21} />
              </button>
            </form>

            {isSearchOpen && !heroSuggestions.length && (
                <div role="status" className="uh-search-suggestions p-4 text-sm">
                  {searchLoading ? 'Looking for openings…' : searchFailed ? 'Some listings are unavailable. Search to retry or browse guides.' : 'Try a role, company or skill, like Python or SDE.'}
                </div>
              )}
              {isSearchOpen && heroSuggestions.length > 0 && (
              <div
                id="uh-hero-search-listbox"
                role="listbox"
                aria-label="Matching exams, degrees, acronyms, programs, companies and skills"
                className="uh-search-suggestions"
              >
                <div className="uh-search-suggestions-head">
                  <span>{query.trim() ? 'Search results' : 'Quick links & openings'}</span>
                  <span className="font-mono text-[11px]">↑↓ · Enter</span>
                </div>
                {heroSuggestions.map((sug, idx) => (
                  <button
                    key={sug.id}
                    type="button"
                    role="option"
                    aria-selected={idx === activeSuggestionIdx}
                    id={'hero-option-'+idx}
                        onMouseDown={e=>e.preventDefault()}
                        className="uh-search-suggestion-item"
                    onClick={() => {
                      setIsSearchOpen(false);
                      if (sug.type === 'shortcut') window.location.assign(sug.href);
                      else if (sug.type === 'opportunity' && sug.opportunityId) {
                        onInspectOpportunity(sug.opportunityId);
                      } else {
                        onExploreOpportunities(sug.queryValue);
                      }
                    }}
                  >
                    <span className="font-medium truncate">{sug.label}</span>
                    <span className="text-xs text-[var(--eiq-muted)] truncate max-w-[42%]">
                      {sug.sublabel}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
      </MatchHero>

      <section className="uh-section" id="opportunity-categories">
        <div className="uh-section-head">
          <div>
            <span className="uh-eyebrow">Discover</span>
            <h2>
              Many paths.
              <br />
              <em>One universe.</em>
            </h2>
          </div>
          <p>Choose a direction. See what is possible.</p>
        </div>
        <div className="uh-bento">
          {categories.map(({ label, detail, pillar, tone }) => {
            return (
              <button
                key={pillar}
                type="button"
                className={'uh-category uh-' + tone}
                onClick={() => onSelectPillar(pillar)}
              >
                <span className="uh-category-art" aria-hidden="true">
                  <CategoryDimensionalArt pillar={pillar} />
                </span>
                <span className="uh-cat-arrow">
                  <ArrowUpRight size={22} />
                </span>
                <span className="uh-cat-copy">
                  <strong>{label}</strong>
                  <small>{detail}</small>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="uh-section eiq-pathways" id="career-pathways" aria-labelledby="eiq-pathways-title">
        <div className="uh-section-head">
          <div>
            <span className="uh-eyebrow">Pathways</span>
            <h2 id="eiq-pathways-title">One degree. <em>Many doors.</em></h2>
          </div>
          <p>Start with an acronym, exam or goal.</p>
        </div>
        <nav aria-label="Career discovery hubs" className="eiq-hub-links">
          <Link href="/opportunity-calendar">Opportunity calendar <ArrowUpRight size={18}/></Link>
          <Link href="/?tab=collections">Curated collections <ArrowUpRight size={18}/></Link>
          <Link href="/opportunity-comparison">Compare opportunities <ArrowUpRight size={18}/></Link>
          <Link href="/career-pathways">Career pathways <ArrowUpRight size={18}/></Link>
          <Link href="/?tab=matches">Eligible opportunities <ArrowUpRight size={18}/></Link>
          <Link href="/?tab=passport&amp;section=skills">Exam Passport <ArrowUpRight size={18}/></Link>
          <Link href="/programs">Recurring programs <ArrowUpRight size={18}/></Link>
          <Link href="/institutions">Companies &amp; institutions <ArrowUpRight size={18}/></Link>
        </nav>
        <div className="eiq-pathway-grid">
          {(
            [
              { name: 'Open source', query: 'open source', example: 'GSoC · Mentorship', tone: 'iris' },
              { name: 'Exam-based hiring', query: 'NQT', example: 'NQT · Assessments', tone: 'sun' },
              { name: 'Government technology', query: 'GATE', example: 'GATE · Technical roles', tone: 'blue' },
              { name: 'Build and compete', query: 'hackathon', example: 'Challenges · Hiring', tone: 'rose' },
            ] as const
          ).map((path) => (
            <button
              key={path.query}
              type="button"
              className={'eiq-pathway eiq-pathway-' + path.tone}
              onClick={() => onExploreOpportunities(path.query)}
            >
              <span className="eiq-pathway-art" aria-hidden="true">
                <PathwayDimensionalArt tone={path.tone} />
              </span>
              <span className="eiq-pathway-copy">
                <strong>{path.name}</strong>
                <span>{path.example}</span>
              </span>
              <ArrowUpRight size={22} aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      <section className="uh-section" id="live-opportunities">
        <div className="uh-section-head">
          <div>
            <span className="uh-eyebrow">Explore</span>
            <h2>
              Real opportunities.{' '}
              <br />
              <em>Real possibilities.</em>
            </h2>
          </div>
          <button
            type="button"
            className="uh-secondary"
            onClick={() => onExploreOpportunities()}
          >
            View catalogue <ArrowRight size={17} />
          </button>
        </div>
        {previews.length > 0 && (isCatalogueRefreshing || catalogueError || isOffline) ? (
          <div className="mb-4">
            <RefreshFreshnessBar
              isRefreshing={isCatalogueRefreshing}
              isOffline={isOffline}
              errorMessage={catalogueError}
              lastUpdatedAt={catalogueLastUpdatedAt}
              onRefresh={onRetryCatalogue}
              label="Opportunity catalogue"
            />
          </div>
        ) : null}
        {previews.length > 0 ? (
          <div className="uh-list" data-testid="homepage-catalogue-live-list">
            {previews.map((o) => (
              <article data-listing={o.category} className="uh-listing" key={o.id}>
                <div className="uh-listing-top">
                  <OpportunityBadge category={o.category} />
                  <button
                    type="button"
                    className="uh-icon"
                    aria-label={
                      getAppStage(o.id) === 'Saved'
                        ? 'Remove saved opportunity'
                        : getAppStage(o.id)
                          ? 'View tracked application'
                          : 'Save opportunity'
                    }
                    aria-pressed={Boolean(getAppStage(o.id))}
                    onClick={() => {
                      const stage = getAppStage(o.id);
                      if (stage && stage !== 'Saved') onOpenTracker();
                      else
                        onUpdateStage(
                          o.id,
                          stage === 'Saved' ? 'Remove' : 'Saved'
                        );
                    }}
                  >
                    <Bookmark
                      size={20}
                      fill={getAppStage(o.id) ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>
                <h3>
                  <button
                    type="button"
                    onClick={() => onInspectOpportunity(o.id)}
                  >
                    {o.title}
                  </button>
                </h3>
                <p>{o.organization}</p>
                <div className="uh-listing-meta">
                  <span>
                    <Calendar size={16} /> {o.deadline || 'Not specified'}
                  </span>
                  <span>
                    {profile.onboardingCompleted
                      ? evaluateEligibility(o, profile).status
                      : 'Not evaluated'}
                  </span>
                </div>
                <div className="uh-listing-bottom">
                  <a
                    href={o.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Official source <ArrowUpRight size={15} />
                  </a>
                  <button
                    type="button"
                    onClick={() => onInspectOpportunity(o.id)}
                  >
                    View details <ArrowRight size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : isCatalogueLoading ? (
          <ExperienceState
            kind="loading"
            variant="section"
            headingLevel="h3"
            skeleton="cards"
            skeletonCount={3}
            testId="homepage-catalogue-loading"
            title="Loading opportunities"
            description="Loading published opportunities from the live catalogue. Synthetic records are never shown."
          />
        ) : isOffline || catalogueError ? (
          <ExperienceState
            kind={isOffline ? 'offline' : 'unavailable'}
            variant="section"
            headingLevel="h3"
            testId="homepage-catalogue-unavailable"
            eyebrow={isOffline ? 'Offline connection' : undefined}
            title={
              isOffline
                ? 'You appear to be offline'
                : 'Live catalogue temporarily unavailable'
            }
            description={isOffline ? 'Reconnect to refresh listings.' : 'Try again shortly or explore the program library while we reconnect.'}
            onRetry={onRetryCatalogue}
            retryLabel="Retry catalogue"
            secondaryActionLabel="Explore recurring programs"
            secondaryActionHref="/programs"
          />
        ) : (
          <ExperienceState
            kind="empty"
            variant="section"
            headingLevel="h3"
            testId="homepage-catalogue-empty"
            title="No openings to preview right now"
            description="Open Discover to check the full catalogue, or explore recurring annual programs meanwhile."
            onSecondaryAction={() => onExploreOpportunities()}
            secondaryActionLabel="Open Discover"
            actionHref="/programs"
            actionLabel="Browse recurring programs"
          />
        )}
      </section>

      <section className="uh-section uh-story" id="how-eligibleiq-works">
        <div className="uh-story-copy">
          <span className="uh-eyebrow">Understand</span>
          <h2>
            Know where{' '}
            <br />
            you <em>stand.</em>
          </h2>
          <p>
            Eligibility should never be a guessing game. Try an example, then
            build your own Passport.
          </p>
          <button
            type="button"
            className="uh-primary"
            onClick={onOpenPassport}
          >
            Build my Passport <ArrowUpRight size={18} />
          </button>
        </div>
        <div className="uh-demo">
          <span className="uh-eyebrow">
            Illustrative example · not a live listing
          </span>
          <h3>Sample technology internship</h3>
          <p>
            Example requirements: engineering degree, CS or circuit branch, 2027
            graduation, and Python.
          </p>
          <div className="uh-fields">
            <label>
              Degree
              <select
                value={degree}
                onChange={(e) => setDegree(e.target.value)}
              >
                <option value="unknown">Select degree</option>
                <option value="engineering">Engineering (B.Tech / B.E.)</option>
                <option value="other">Other degree</option>
              </select>
            </label>
            <label>
              Branch
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
              >
                <option value="unknown">Select branch</option>
                <option value="cs_circuit">Computer Science / ECE / EE</option>
                <option value="core">Mechanical / Civil / Chemical</option>
                <option value="other">Other branch</option>
              </select>
            </label>
            <label>
              Graduation
              <select value={year} onChange={(e) => setYear(e.target.value)}>
                <option value="unknown">Select year</option>
                <option value="2027">2027</option>
                <option value="other">Another year</option>
              </select>
            </label>
            <label>
              Python
              <select
                value={skills}
                onChange={(e) => setSkills(e.target.value)}
              >
                <option value="unknown">Select skill level</option>
                <option value="yes">I know Python</option>
                <option value="no">Not yet</option>
              </select>
            </label>
          </div>
          <div className="uh-result" aria-live="polite">
            <CheckCircle2 size={25} className="shrink-0" />
            <div>
              <small>Example result</small>
              <strong>{exampleEvaluation.status}</strong>
              <span className="uh-result-detail">
                {exampleEvaluation.detail}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="uh-section" id="deadline-lifecycle">
        <div className="uh-section-head">
          <div>
            <span className="uh-eyebrow">Prepare</span>
            <h2>
              Before the{' '}
              <br />
              <em>window closes.</em>
            </h2>
          </div>
          <div className="uh-deadline-controls">
            <p>Keep the dates that matter in sight.</p>
            <div
              className="uh-mode-switch"
              role="group"
              aria-label="Illustrative deadline scenario"
            >
              <button
                type="button"
                aria-pressed={deadlineScenario === 'standard'}
                className={deadlineScenario === 'standard' ? 'active' : ''}
                onClick={() => setDeadlineScenario('standard')}
              >
                Standard schedule
              </button>
              <button
                type="button"
                aria-pressed={deadlineScenario === 'changed'}
                className={deadlineScenario === 'changed' ? 'active' : ''}
                onClick={() => setDeadlineScenario('changed')}
              >
                Deadline changed (illustrative)
              </button>
            </div>
          </div>
        </div>
        <div
          className={
            'uh-timeline' +
            (deadlineScenario === 'changed' ? ' uh-timeline-changed' : '')
          }
        >
          {timelineSteps.map((item, i) => (
            <div key={item.title}>
              <span className="uh-time-dot">{i + 1}</span>
              <strong>{item.title}</strong>
              <small>{item.detail}</small>
            </div>
          ))}
        </div>
        {deadlineScenario === 'changed' && (
          <div
            className="uh-deadline-callout"
            role="status"
            aria-live="polite"
            data-testid="illustrative-changed-deadline-state"
          >
            <span className="uh-eyebrow">
              Illustrative deadline-change state · not a live notice
            </span>
            <p>
              When an official organizer extends or revises a closing date, the
              earlier deadline is marked as superseded so your tracked reminders
              follow the verified revision.
            </p>
          </div>
        )}
        <div className="uh-timeline-footer">
          <p className="uh-note">
            Illustrative application lifecycle. Dates depend on the official
            source.
          </p>
          <button
            type="button"
            className="uh-secondary"
            onClick={onOpenTracker}
          >
            Open tracker <ArrowRight size={16} />
          </button>
        </div>
      </section>

      <section className="uh-section uh-story uh-journey">
        <div className="uh-story-copy">
          <span className="uh-eyebrow">Act</span>
          <h2>
            Small steps.{' '}
            <br />
            <em>Big things.</em>
          </h2>
          <p>
            Give every opportunity a next step, from the first discovery to the
            final outcome.
          </p>
          <button
            type="button"
            className="uh-primary"
            onClick={onOpenTracker}
          >
            My tracker <ArrowUpRight size={18} />
          </button>
          <button
            type="button"
            className="uh-text-button"
            onClick={onOpenCollections}
          >
            Browse curated collections
          </button>
        </div>
        <div className="uh-demo">
          <span className="uh-eyebrow">Interactive tracker preview</span>
          <h3>{journey[step]}</h3>
          <div className="uh-progress">
            {journey.map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={step === i}
                onClick={() => setStep(i)}
                className={step === i ? 'active' : ''}
              >
                <span>{i + 1}</span>
                {label}
              </button>
            ))}
          </div>
          <p aria-live="polite">
            {
              [
                'Find an opportunity worth exploring.',
                'Keep it in your collection.',
                'Record your application progress.',
                'Prepare for the next assessment.',
                'Record the outcome and move forward.',
              ][step]
            }
          </p>
        </div>
      </section>

      <section className="uh-final">
        <div className="uh-final-orbit" aria-hidden="true" />
        <span className="uh-eyebrow">Never find out too late</span>
        <h2>
          Your future{' '}
          <br />
          <em>won&apos;t wait.</em>
        </h2>
        <button
          type="button"
          className="uh-primary"
          onClick={() => onExploreOpportunities()}
        >
          Start discovering <ArrowUpRight size={18} />
        </button>
      </section>
    </div>
  );
}

export const MaukaLoopHomepage = EligibleIQHomepage;
export default EligibleIQHomepage;


function pageTerm(value:string){
  return value.toLowerCase().replace(/^https?:\/\/eligible-iq\.vercel\.app/i,'').replace(/[^a-z0-9]+/g,' ').trim();
}
const shortcuts = [
  {id:'job-guide', type:'shortcut', label:'How to get a job in 2027?', sublabel:'Career guide', href:'/job-guide-2027',
   terms:['job guide 2027','job guide','how to get a job in 2027','how to get a job','2027 guide','career guide']},
  {id:'career-quest', type:'shortcut', label:'Get Job ASAP! · Career Quest', sublabel:'Challenges & goals', href:'/career-quest',
   terms:['career quest','get job asap','get job asap career quest','challenge','challenges','daily missions','today’s goal','daily goal','yearly goal','resolution','todo','level up','time tracking','insights']}
] as const;
