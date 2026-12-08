'use client';

import React, { useState, useMemo } from 'react';
import {
  Search,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  Minus,
  ExternalLink,
  Layers,
  Target,
  Compass,
  ListChecks,
  FlaskConical,
  BookOpen,
  BarChart3,
  ArrowRight,
  Lock,
  Sparkles,
  Filter,
} from 'lucide-react';
import {
  COMPETITOR_GROUPS,
  COMPETITOR_PROFILES,
  MATRIX_COMPETITOR_COLUMNS,
  FEATURE_COMPARISON_MATRIX,
  RESEARCH_SOURCES,
  RESEARCH_QUALITY_SUMMARY,
  CompetitorGroupCode,
  EvidenceBadge,
  MatrixStatus,
  FeatureMatrixRow,
} from '@/lib/competitive-intelligence-data';
import {
  MARKET_GAP_ANALYSIS,
  COMPETITOR_DIRECT_ANSWERS,
  STRATEGIC_DIRECTIONS,
  NICHE_STRATEGY_RECOMMENDATION,
  SIGNATURE_PRODUCT_EXPERIENCE,
  TRUST_AND_DATA_QUALITY_SYSTEM,
  MONETIZATION_EVALUATION,
  PRIORITIZED_ROADMAP_FEATURES,
  VALIDATION_EXPERIMENTS,
  NINETY_DAY_METRICS_FRAMEWORK,
} from '@/lib/product-differentiation-data';

type StudioTab =
  | 'landscape'
  | 'profiles'
  | 'matrix'
  | 'gaps'
  | 'strategy'
  | 'roadmap'
  | 'experiments'
  | 'sources'
  | 'quality';

interface CompetitiveIntelligenceStudioProps {
  activeBrandName: string;
  onTriggerSignatureExperience?: () => void;
}

function getEvidenceColorClasses(badge: EvidenceBadge): string {
  switch (badge) {
    case 'Verified Official':
      return 'text-[#0F766E] bg-[#0F766E]/10 border-[#0F766E]/25';
    case 'Competitor Claim':
      return 'text-[#4338CA] bg-[#4338CA]/10 border-[#4338CA]/25';
    case 'Community Feedback':
      return 'text-amber-700 bg-amber-50 border-amber-200';
    case 'Strategic Analysis':
      return 'text-slate-700 bg-slate-100 border-slate-300';
    case 'Not Verified':
      return 'text-rose-700 bg-rose-50 border-rose-200';
  }
}

function renderMatrixCellBadge(status: MatrixStatus) {
  switch (status) {
    case 'Confirmed':
      return (
        <span className="inline-flex items-center gap-1 font-medium text-[#0F766E]">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Confirmed</span>
        </span>
      );
    case 'Partial or limited':
      return (
        <span className="inline-flex items-center gap-1 font-medium text-amber-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Partial</span>
        </span>
      );
    case 'Not verified':
      return (
        <span className="inline-flex items-center gap-1 font-medium text-slate-500">
          <HelpCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Not verified</span>
        </span>
      );
    case 'Not applicable':
      return (
        <span className="inline-flex items-center gap-1 text-slate-400">
          <Minus className="w-3.5 h-3.5 shrink-0" />
          <span>N/A</span>
        </span>
      );
  }
}

export default function CompetitiveIntelligenceStudio({
  activeBrandName,
  onTriggerSignatureExperience,
}: CompetitiveIntelligenceStudioProps) {
  const [activeStudioTab, setActiveStudioTab] = useState<StudioTab>('landscape');

  // Module A: Landscape filters
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<'ALL' | CompetitorGroupCode>('ALL');
  const [selectedGeoFilter, setSelectedGeoFilter] = useState<'ALL' | 'India' | 'Global' | 'India + Global'>('ALL');
  const [selectedRelationshipFilter, setSelectedRelationshipFilter] = useState<string>('ALL');

  // Module B: Competitor Profile selector & filters
  const [profileSearchQuery, setProfileSearchQuery] = useState('');
  const [profileGroupFilter, setProfileGroupFilter] = useState<'ALL' | CompetitorGroupCode>('ALL');
  const [selectedCompetitorId, setSelectedCompetitorId] = useState<string>(COMPETITOR_PROFILES[0].id);

  // Module C: Feature Matrix filters & cell inspector
  const [matrixCategoryFilter, setMatrixCategoryFilter] = useState<string>('ALL');
  const [matrixSearchQuery, setMatrixSearchQuery] = useState('');
  const [inspectedCell, setInspectedCell] = useState<{
    row: FeatureMatrixRow;
    competitorId: string;
    competitorName: string;
  } | null>({
    row: FEATURE_COMPARISON_MATRIX[12], // Rule-by-rule eligibility explanation default
    competitorId: 'unstop',
    competitorName: 'Unstop',
  });

  // Module F: Roadmap priority filter & interactive overrides
  const [roadmapPriorityFilter, setRoadmapPriorityFilter] = useState<'ALL' | 'P0' | 'P1' | 'P2' | 'P3'>('ALL');
  const [customPriorityOverrides, setCustomPriorityOverrides] = useState<Record<string, 'P0' | 'P1' | 'P2' | 'P3'>>({});

  // Module H: Source registry filter
  const [sourceEvidenceFilter, setSourceEvidenceFilter] = useState<'ALL' | EvidenceBadge>('ALL');

  const filteredGroups = useMemo(() => {
    return COMPETITOR_GROUPS.filter((g) => {
      if (selectedGroupFilter !== 'ALL' && g.code !== selectedGroupFilter) return false;
      if (selectedGeoFilter !== 'ALL' && g.geographicFocus !== selectedGeoFilter) return false;
      if (
        selectedRelationshipFilter !== 'ALL' &&
        g.relationshipToMaukaLoop !== selectedRelationshipFilter
      ) {
        return false;
      }
      return true;
    });
  }, [selectedGroupFilter, selectedGeoFilter, selectedRelationshipFilter]);

  const filteredProfiles = useMemo(() => {
    return COMPETITOR_PROFILES.filter((p) => {
      if (profileGroupFilter !== 'ALL' && p.groupCode !== profileGroupFilter) return false;
      if (profileSearchQuery.trim()) {
        const q = profileSearchQuery.toLowerCase();
        const inName = p.name.toLowerCase().includes(q);
        const inTag = p.taglineOrPositioning.toLowerCase().includes(q);
        const inOpp = p.opportunityTypes.some((o) => o.toLowerCase().includes(q));
        if (!inName && !inTag && !inOpp) return false;
      }
      return true;
    });
  }, [profileGroupFilter, profileSearchQuery]);

  const activeCompetitorProfile = useMemo(() => {
    return (
      COMPETITOR_PROFILES.find((p) => p.id === selectedCompetitorId) ||
      filteredProfiles[0] ||
      COMPETITOR_PROFILES[0]
    );
  }, [selectedCompetitorId, filteredProfiles]);

  const filteredMatrixRows = useMemo(() => {
    return FEATURE_COMPARISON_MATRIX.filter((row) => {
      if (matrixCategoryFilter !== 'ALL' && row.category !== matrixCategoryFilter) return false;
      if (matrixSearchQuery.trim()) {
        const q = matrixSearchQuery.toLowerCase();
        return (
          row.featureName.toLowerCase().includes(q) ||
          row.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [matrixCategoryFilter, matrixSearchQuery]);

  const displayedRoadmap = useMemo(() => {
    return PRIORITIZED_ROADMAP_FEATURES.map((item) => ({
      ...item,
      effectivePriority: customPriorityOverrides[item.id] || item.priority,
    })).filter((item) => {
      if (roadmapPriorityFilter === 'ALL') return true;
      return item.effectivePriority === roadmapPriorityFilter;
    });
  }, [roadmapPriorityFilter, customPriorityOverrides]);

  const filteredSources = useMemo(() => {
    return RESEARCH_SOURCES.filter((s) => {
      if (sourceEvidenceFilter !== 'ALL' && s.evidenceBadge !== sourceEvidenceFilter) return false;
      return true;
    });
  }, [sourceEvidenceFilter]);

  const studioTabs: { id: StudioTab; code: string; label: string; icon: React.ReactNode }[] = [
    { id: 'landscape', code: 'A', label: 'Competitive Landscape', icon: <Layers className="w-4 h-4" /> },
    { id: 'profiles', code: 'B', label: 'Competitor Profiles', icon: <Search className="w-4 h-4" /> },
    { id: 'matrix', code: 'C', label: '32-Feature Matrix', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'gaps', code: 'D', label: 'Market Gap Analysis', icon: <Target className="w-4 h-4" /> },
    { id: 'strategy', code: 'E', label: 'Strategic Positioning & Niche', icon: <Compass className="w-4 h-4" /> },
    { id: 'roadmap', code: 'F', label: 'P0–P3 Prioritization', icon: <ListChecks className="w-4 h-4" /> },
    { id: 'experiments', code: 'G', label: 'Validation & 90-Day Metrics', icon: <FlaskConical className="w-4 h-4" /> },
    { id: 'sources', code: 'H', label: 'Source Registry', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'quality', code: 'I', label: 'Research Quality & Trust', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-8 text-[#172033]">
      {/* Studio Header Banner */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
              COMPETITIVE INTELLIGENCE & PRODUCT DIFFERENTIATION STUDIO · RESEARCH DATE 2026-11-01
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033]">
              How {activeBrandName} Wins Against Incumbents, Aggregators & Ad-Heavy Portals
            </h2>
            <p className="text-sm sm:text-base text-[#64748B] leading-relaxed">
              Evidence-backed teardown across 8 competitor categories, 32 discovery & verification
              capabilities, 8 structural market gaps, and our niche-first product wedge for Indian
              students and early-career candidates.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
            {onTriggerSignatureExperience && (
              <button
                type="button"
                onClick={onTriggerSignatureExperience}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-sm font-semibold transition-colors cursor-pointer shadow-xs"
              >
                <Sparkles className="w-4 h-4" />
                <span>Test 2nd-Year B.Tech Signature Journey</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <div className="text-xs text-[#64748B] font-mono tabular-nums text-right">
              8 Groups · 12 Matrix Competitors · 32 Features · 16 Cited Sources
            </div>
          </div>
        </div>

        {/* Sub-navigation bar for Modules A-I */}
        <div className="mt-6 pt-5 border-t border-[#E2E8F0] flex flex-wrap gap-2">
          {studioTabs.map((tab) => {
            const isActive = activeStudioTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveStudioTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer border ${
                  isActive
                    ? 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                    : 'bg-[#FAFAFC] text-[#172033] border-[#E2E8F0] hover:border-[#4338CA]/40'
                }`}
              >
                <span className="font-mono text-xs opacity-75">{tab.code}.</span>
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* MODULE A: COMPETITIVE LANDSCAPE (8 CLASSIFICATION GROUPS) */}
      {activeStudioTab === 'landscape' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                A. Competitive Landscape Taxonomy (Groups A–H)
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Filter the 8 market classifications by group, geography, or strategic relationship
                to {activeBrandName}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedGroupFilter}
                onChange={(e) =>
                  setSelectedGroupFilter(e.target.value as 'ALL' | CompetitorGroupCode)
                }
                aria-label="Filter by Competitor Group"
                className="text-xs sm:text-sm bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All 8 Groups (A–H)</option>
                {COMPETITOR_GROUPS.map((g) => (
                  <option key={g.code} value={g.code}>
                    Group {g.code}: {g.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedGeoFilter}
                onChange={(e) =>
                  setSelectedGeoFilter(
                    e.target.value as 'ALL' | 'India' | 'Global' | 'India + Global'
                  )
                }
                aria-label="Filter by Geographic Focus"
                className="text-xs sm:text-sm bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Geographies</option>
                <option value="India">India Focus</option>
                <option value="India + Global">India + Global</option>
                <option value="Global">Global Focus</option>
              </select>

              <select
                value={selectedRelationshipFilter}
                onChange={(e) => setSelectedRelationshipFilter(e.target.value)}
                aria-label="Filter by Strategic Relationship"
                className="text-xs sm:text-sm bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Strategic Relationships</option>
                <option value="Direct Competitor">Direct Competitors</option>
                <option value="Adjacent / Category Specialist">Category Specialists</option>
                <option value="Upstream Ecosystem Source">Upstream Ecosystem Sources</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredGroups.map((group) => (
              <div
                key={group.code}
                className="bg-white border border-[#E2E8F0] rounded-xl p-6 flex flex-col justify-between space-y-5 hover:border-[#4338CA]/40 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
                        GROUP {group.code} · {group.geographicFocus}
                      </div>
                      <h4 className="text-lg font-bold text-[#172033] mt-0.5">{group.name}</h4>
                    </div>
                    <span
                      className={`text-xs font-medium px-2.5 py-1 rounded-md border shrink-0 ${
                        group.relationshipToMaukaLoop === 'Direct Competitor'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : group.relationshipToMaukaLoop === 'Upstream Ecosystem Source'
                          ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                          : 'bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      {group.relationshipToMaukaLoop}
                    </span>
                  </div>

                  <p className="text-sm text-[#64748B] leading-relaxed">{group.description}</p>

                  <div className="pt-2 border-t border-[#E2E8F0] space-y-2 text-xs">
                    <div>
                      <span className="font-semibold text-[#172033]">Representative Platforms: </span>
                      <span className="text-[#4338CA] font-medium">
                        {group.representativePlatforms.join(' · ')}
                      </span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#172033]">Opportunity Coverage: </span>
                      <span className="text-[#64748B]">
                        {group.opportunityTypesCovered.join(' · ')}
                      </span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#172033]">Primary Audience: </span>
                      <span className="text-[#64748B]">{group.typicalUsers}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#172033]">Typical Monetization: </span>
                      <span className="text-[#64748B]">{group.typicalBusinessModel}</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#E2E8F0] text-xs">
                  <div className="bg-[#FAFAFC] p-3 rounded-lg border border-[#E2E8F0]">
                    <div className="font-semibold text-[#0F766E] mb-1">Why Students Visit</div>
                    <p className="text-[#64748B] leading-relaxed">{group.whyUsersVisit}</p>
                  </div>
                  <div className="bg-[#FAFAFC] p-3 rounded-lg border border-[#E2E8F0]">
                    <div className="font-semibold text-amber-800 mb-1">
                      Why Students Supplement / Leave
                    </div>
                    <p className="text-[#64748B] leading-relaxed">
                      {group.whyUsersLeaveOrSupplement}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODULE B: COMPETITOR PROFILES */}
      {activeStudioTab === 'profiles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Directory List */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3">
              <div className="text-sm font-bold text-[#172033]">
                B. Competitor Teardown Directory ({filteredProfiles.length})
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={profileSearchQuery}
                  onChange={(e) => setProfileSearchQuery(e.target.value)}
                  placeholder="Search Unstop, InternAtlas, AICTE..."
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg text-[#172033]"
                />
              </div>
              <select
                value={profileGroupFilter}
                onChange={(e) =>
                  setProfileGroupFilter(e.target.value as 'ALL' | CompetitorGroupCode)
                }
                aria-label="Filter competitor list by group"
                className="w-full text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Groups (A–H)</option>
                {COMPETITOR_GROUPS.map((g) => (
                  <option key={g.code} value={g.code}>
                    Group {g.code}: {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
              {filteredProfiles.map((comp) => {
                const isSelected = activeCompetitorProfile.id === comp.id;
                return (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => setSelectedCompetitorId(comp.id)}
                    className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#4338CA]/5 border-[#4338CA] shadow-xs'
                        : 'bg-white border-[#E2E8F0] hover:border-[#4338CA]/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-sm text-[#172033]">{comp.name}</div>
                      <span className="text-[11px] font-mono text-[#4338CA] shrink-0">
                        Grp {comp.groupCode}
                      </span>
                    </div>
                    <div className="text-xs text-[#64748B] mt-1 line-clamp-2">
                      {comp.taglineOrPositioning}
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#64748B] font-mono">
                      <span>{comp.geographicFocus}</span>
                      <span
                        className={`px-2 py-0.5 rounded border ${getEvidenceColorClasses(
                          comp.overallConfidence
                        )}`}
                      >
                        {comp.overallConfidence}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Profile Inspector */}
          <div className="lg:col-span-8">
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
                <div>
                  <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
                    GROUP {activeCompetitorProfile.groupCode} · {activeCompetitorProfile.groupName}
                  </div>
                  <h3 className="text-2xl font-bold text-[#172033] mt-1">
                    {activeCompetitorProfile.name}
                  </h3>
                  <p className="text-sm text-[#64748B] mt-1">
                    {activeCompetitorProfile.taglineOrPositioning}
                  </p>
                </div>

                <div className="flex flex-col sm:items-end gap-2 shrink-0">
                  <span
                    className={`text-xs font-medium px-2.5 py-1 rounded border ${getEvidenceColorClasses(
                      activeCompetitorProfile.overallConfidence
                    )}`}
                  >
                    Confidence: {activeCompetitorProfile.overallConfidence}
                  </span>
                  {activeCompetitorProfile.officialWebsite.startsWith('http') ? (
                    <a
                      href={activeCompetitorProfile.officialWebsite}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-mono text-[#4338CA] hover:underline"
                    >
                      <span>{activeCompetitorProfile.officialWebsite}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <span className="text-xs font-mono text-[#64748B]">
                      {activeCompetitorProfile.officialWebsite}
                    </span>
                  )}
                  <span className="text-[11px] font-mono text-[#64748B]">
                    Research Date: {activeCompetitorProfile.researchDate}
                  </span>
                </div>
              </div>

              {/* Metadata Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#FAFAFC] p-4 rounded-xl border border-[#E2E8F0] text-xs">
                <div>
                  <div className="font-semibold text-[#172033] mb-1">Target Audience</div>
                  <div className="text-[#64748B] leading-relaxed">
                    {activeCompetitorProfile.primaryAudience.join(' · ')}
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-[#172033] mb-1">Opportunity Types</div>
                  <div className="text-[#64748B] leading-relaxed">
                    {activeCompetitorProfile.opportunityTypes.join(' · ')}
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-[#172033] mb-1">Strategic Overlap</div>
                  <div className="font-medium text-[#4338CA]">
                    {activeCompetitorProfile.strategicThreatLevel}
                  </div>
                  <div className="text-[#64748B] mt-1">
                    Focus: {activeCompetitorProfile.geographicFocus}
                  </div>
                </div>
              </div>

              {/* Core Strengths & Verified Capabilities */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h4 className="text-sm font-bold text-[#0F766E] uppercase tracking-wider font-mono">
                    Core Strengths & Verified Capabilities
                  </h4>
                  <div className="space-y-3">
                    {[
                      ...activeCompetitorProfile.coreStrengths,
                      ...activeCompetitorProfile.verifiedCapabilities,
                    ].map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-2"
                      >
                        <p className="text-xs sm:text-sm text-[#172033] leading-relaxed">
                          {item.statement}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded border font-medium ${getEvidenceColorClasses(
                              item.evidenceType
                            )}`}
                          >
                            {item.evidenceType}
                          </span>
                          <span className="text-[#64748B]">{item.sourceNote}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Evidence-Backed Limitations */}
                <div className="space-y-3">
                  <h4 className="text-sm font-bold text-amber-800 uppercase tracking-wider font-mono">
                    Evidence-Backed Limitations & Gaps
                  </h4>
                  <div className="space-y-3">
                    {activeCompetitorProfile.evidenceBackedLimitations.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-lg bg-amber-50/40 border border-amber-200/80 space-y-2"
                      >
                        <p className="text-xs sm:text-sm text-[#172033] leading-relaxed">
                          {item.statement}
                        </p>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded border font-medium ${getEvidenceColorClasses(
                              item.evidenceType
                            )}`}
                          >
                            {item.evidenceType}
                          </span>
                          <span className="text-[#64748B]">{item.sourceNote}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Deep-Dive Operational Attributes */}
              <div className="pt-4 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="font-semibold text-[#172033]">
                    Trust & Verification Approach:{' '}
                  </span>
                  <span className="text-[#64748B]">
                    {activeCompetitorProfile.trustAndVerificationApproach}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[#172033]">Filtering Capabilities: </span>
                  <span className="text-[#64748B]">
                    {activeCompetitorProfile.filteringCapabilities.join(' · ')}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[#172033]">Personalization & Alerts: </span>
                  <span className="text-[#64748B]">
                    {activeCompetitorProfile.personalizationAndAlerts}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-[#172033]">Monetization Model: </span>
                  <span className="text-[#64748B]">
                    {activeCompetitorProfile.monetizationDetails}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODULE C: 32-FEATURE COMPARISON MATRIX */}
      {activeStudioTab === 'matrix' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#172033]">
                  C. 32-Feature × 12-Competitor Comparison Matrix
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B]">
                  Click any cell in the matrix below to inspect the underlying evidence note and
                  verification classification.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={matrixSearchQuery}
                    onChange={(e) => setMatrixSearchQuery(e.target.value)}
                    placeholder="Filter 32 features..."
                    className="pl-9 pr-3 py-1.5 text-xs sm:text-sm bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg text-[#172033]"
                  />
                </div>

                <select
                  value={matrixCategoryFilter}
                  onChange={(e) => setMatrixCategoryFilter(e.target.value)}
                  aria-label="Filter matrix by capability category"
                  className="text-xs sm:text-sm bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-1.5 text-[#172033]"
                >
                  <option value="ALL">All 5 Capability Categories (32 Features)</option>
                  <option value="Opportunity Coverage">Opportunity Coverage (1–10)</option>
                  <option value="Discovery & Eligibility Intelligence">
                    Discovery & Eligibility Intelligence (11–17)
                  </option>
                  <option value="Deadline & Workflow Tools">
                    Deadline & Workflow Tools (18–22)
                  </option>
                  <option value="Trust, Verification & AI">
                    Trust, Verification & AI (23–29)
                  </option>
                  <option value="Access & Monetization">Access & Monetization (30–32)</option>
                </select>
              </div>
            </div>

            {/* Active Cell Evidence Inspector Bar */}
            {inspectedCell && (
              <div className="bg-[#FAFAFC] border border-[#4338CA]/30 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-[#4338CA] font-semibold">
                    CELL EVIDENCE INSPECTOR · {inspectedCell.row.featureName} ×{' '}
                    {inspectedCell.competitorName}
                  </div>
                  <div className="text-xs sm:text-sm text-[#172033]">
                    <span className="font-semibold">Finding: </span>
                    {inspectedCell.row.cells[inspectedCell.competitorId]?.note}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {renderMatrixCellBadge(
                    inspectedCell.row.cells[inspectedCell.competitorId]?.status || 'Not verified'
                  )}
                  <span
                    className={`text-xs px-2.5 py-1 rounded border font-medium ${getEvidenceColorClasses(
                      inspectedCell.row.cells[inspectedCell.competitorId]?.evidence ||
                        'Not Verified'
                    )}`}
                  >
                    {inspectedCell.row.cells[inspectedCell.competitorId]?.evidence}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Horizontally Scrollable Table */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[1280px]">
                <thead>
                  <tr className="bg-[#FAFAFC] border-b border-[#E2E8F0] text-[11px] font-mono uppercase text-[#64748B]">
                    <th className="py-3.5 px-4 sticky left-0 bg-[#FAFAFC] z-10 w-64 border-r border-[#E2E8F0]">
                      Feature / Capability ({filteredMatrixRows.length})
                    </th>
                    <th className="py-3.5 px-3 bg-[#4338CA]/8 text-[#4338CA] font-bold border-r border-[#E2E8F0] w-36">
                      {activeBrandName} (Target)
                    </th>
                    {MATRIX_COMPETITOR_COLUMNS.map((col) => (
                      <th key={col.id} className="py-3.5 px-3 font-semibold text-[#172033]">
                        <div>{col.short}</div>
                        <div className="text-[10px] text-[#64748B] font-normal">Grp {col.group}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] text-xs">
                  {filteredMatrixRows.map((row) => (
                    <tr key={row.id} className="hover:bg-[#FAFAFC]/80 transition-colors">
                      <td className="py-3 px-4 sticky left-0 bg-white z-10 border-r border-[#E2E8F0]">
                        <div className="font-semibold text-[#172033]">{row.featureName}</div>
                        <div className="text-[11px] text-[#64748B] line-clamp-1" title={row.description}>
                          {row.description}
                        </div>
                      </td>
                      <td
                        className="py-3 px-3 bg-[#4338CA]/4 border-r border-[#E2E8F0]"
                        title={row.maukaLoopTarget.note}
                      >
                        {renderMatrixCellBadge(row.maukaLoopTarget.status)}
                        <div className="text-[10px] text-[#64748B] mt-0.5 line-clamp-1">
                          {row.maukaLoopTarget.note}
                        </div>
                      </td>
                      {MATRIX_COMPETITOR_COLUMNS.map((col) => {
                        const cell = row.cells[col.id];
                        const isSelected =
                          inspectedCell?.row.id === row.id &&
                          inspectedCell?.competitorId === col.id;
                        return (
                          <td
                            key={col.id}
                            onClick={() =>
                              setInspectedCell({
                                row,
                                competitorId: col.id,
                                competitorName: col.name,
                              })
                            }
                            className={`py-3 px-3 cursor-pointer transition-colors ${
                              isSelected ? 'bg-[#4338CA]/12 ring-1 ring-inset ring-[#4338CA]' : ''
                            }`}
                            title={`${col.name}: ${cell?.note} (${cell?.evidence})`}
                          >
                            {renderMatrixCellBadge(cell?.status || 'Not verified')}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODULE D: MARKET GAP ANALYSIS */}
      {activeStudioTab === 'gaps' && (
        <div className="space-y-8">
          {/* Direct Answers on InternAtlas, UpNxtWork, Unstop & Defensibility */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {COMPETITOR_DIRECT_ANSWERS.howCloseAreInternAtlasUpNxtWorkUnstop.map((item) => (
              <div
                key={item.competitor}
                className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-2"
              >
                <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
                  DIRECT CLOSENESS ASSESSMENT
                </div>
                <h4 className="text-base font-bold text-[#172033]">
                  How Close Is {item.competitor}?
                </h4>
                <p className="text-xs sm:text-sm text-[#64748B] leading-relaxed">
                  {item.closenessSummary}
                </p>
              </div>
            ))}
          </div>

          {/* 8 Structural Market Gaps */}
          <div className="space-y-4">
            <h3 className="text-xl font-bold text-[#172033]">
              D. 8 Validated Market Gaps Across the Indian Student Opportunity Ecosystem
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {MARKET_GAP_ANALYSIS.map((gap) => (
                <div
                  key={gap.id}
                  className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-xs font-mono font-semibold text-[#4338CA]">
                        GAP 0{gap.gapNumber}
                      </span>
                      <h4 className="text-base font-bold text-[#172033] mt-0.5">{gap.title}</h4>
                    </div>
                    <span
                      className={`text-[11px] px-2.5 py-0.5 rounded border font-medium shrink-0 ${getEvidenceColorClasses(
                        gap.evidenceType
                      )}`}
                    >
                      {gap.evidenceType}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-[#172033] leading-relaxed">
                    {gap.problemStatement}
                  </p>

                  <div className="text-xs space-y-1.5 pt-2 border-t border-[#E2E8F0]">
                    <div>
                      <span className="font-semibold text-[#172033]">Who Suffers Most: </span>
                      <span className="text-[#64748B]">{gap.whoSuffersMost}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#172033]">
                        Why Incumbents Under-Serve It:{' '}
                      </span>
                      <span className="text-[#64748B]">{gap.whyIncumbentsUnderServeIt}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
                    <div className="bg-amber-50/50 border border-amber-200/80 rounded-lg p-3">
                      <div className="font-semibold text-amber-900 mb-1">
                        Easy to Copy (30 Days)
                      </div>
                      <p className="text-[#64748B]">{gap.copyabilityVsDefensibility.easyToCopyIn30Days}</p>
                    </div>
                    <div className="bg-[#0F766E]/6 border border-[#0F766E]/25 rounded-lg p-3">
                      <div className="font-semibold text-[#0F766E] mb-1">
                        Defensible Moat (12–24 Months)
                      </div>
                      <p className="text-[#172033]">
                        {gap.copyabilityVsDefensibility.defensibleOver12To24Months}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* What We Deliberately Avoid Building */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-rose-700 font-mono text-xs uppercase font-semibold">
              <Lock className="w-4 h-4" />
              <span>Strategic Anti-Goals · What {activeBrandName} Must Deliberately Avoid</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {COMPETITOR_DIRECT_ANSWERS.whatWeShouldDeliberatelyAvoidBuilding.map((rule, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-lg bg-rose-50/40 border border-rose-200 text-xs sm:text-sm text-[#172033]"
                >
                  {rule}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODULE E: STRATEGIC POSITIONING, NICHE WEDGE & SIGNATURE JOURNEY */}
      {activeStudioTab === 'strategy' && (
        <div className="space-y-8">
          {/* Evaluation of Strategic Directions A-G */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                E1. Evaluation of Strategic Product Directions (Directions A–G)
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Note: Numeric scores (1–10) below are strategic estimates used for internal product
                trade-off calibration, not measured external benchmarks.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs min-w-[960px]">
                <thead>
                  <tr className="bg-[#FAFAFC] border-b border-[#E2E8F0] font-mono text-[11px] uppercase text-[#64748B]">
                    <th className="py-3 px-4">Direction</th>
                    <th className="py-3 px-3">User Value</th>
                    <th className="py-3 px-3">Pain Urgency</th>
                    <th className="py-3 px-3">Diff. Strength</th>
                    <th className="py-3 px-3">Eng. / Data Effort</th>
                    <th className="py-3 px-3">Strategic Verdict</th>
                    <th className="py-3 px-4">Why / Trade-Off Rationale</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {STRATEGIC_DIRECTIONS.map((dir) => (
                    <tr key={dir.code} className="hover:bg-[#FAFAFC]">
                      <td className="py-3.5 px-4 font-semibold text-[#172033] w-64">
                        <div>{dir.name}</div>
                        <div className="text-[11px] font-normal text-[#64748B] mt-0.5">
                          {dir.summary}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 font-mono tabular-nums font-bold text-[#4338CA]">
                        {dir.userValueScore}/10
                      </td>
                      <td className="py-3.5 px-3 font-mono tabular-nums font-bold text-[#0F766E]">
                        {dir.urgencyOfPainScore}/10
                      </td>
                      <td className="py-3.5 px-3 font-mono tabular-nums font-bold text-[#172033]">
                        {dir.differentiationStrength}/10
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[11px] text-[#64748B]">
                        Eng: {dir.engineeringComplexity} · Data: {dir.dataAcquisitionDifficulty}
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`px-2.5 py-1 rounded border font-medium text-[11px] ${
                            dir.verdict.includes('Core')
                              ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                              : 'bg-[#4338CA]/10 text-[#4338CA] border-[#4338CA]/25'
                          }`}
                        >
                          {dir.verdict}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-[#64748B] max-w-xs leading-relaxed">
                        {dir.rationale}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Initial Niche Recommendation */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div>
              <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
                INITIAL MARKET WEDGE & SEGMENT SEQUENCING
              </div>
              <h3 className="text-lg font-bold text-[#172033] mt-1">
                {NICHE_STRATEGY_RECOMMENDATION.synthesisStatement}
              </h3>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {NICHE_STRATEGY_RECOMMENDATION.segments.map((seg) => (
                <div
                  key={seg.id}
                  className="p-5 rounded-xl border border-[#E2E8F0] bg-[#FAFAFC] space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <span
                      className={`inline-block text-xs font-mono font-semibold px-2.5 py-1 rounded border ${
                        seg.tierClassification.includes('Primary')
                          ? 'bg-[#4338CA] text-white border-[#4338CA]'
                          : seg.tierClassification.includes('Secondary')
                          ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                          : 'bg-slate-200 text-slate-700 border-slate-300'
                      }`}
                    >
                      {seg.tierClassification}
                    </span>
                    <h4 className="text-base font-bold text-[#172033]">{seg.segmentName}</h4>
                    <p className="text-xs text-[#64748B] leading-relaxed">
                      {seg.whyThisPlacement}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-[#E2E8F0] text-[11px] font-mono text-[#64748B] space-y-1">
                    <div>Market Size: {seg.marketSizeInIndia}</div>
                    <div>
                      Urgency: {seg.urgencyScore}/10 · Peer Virality: {seg.willingnessToShareWithPeers}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Signature Product Experience: Second-Year B.Tech Student */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-mono uppercase tracking-wider text-[#0F766E] font-semibold">
                  SIGNATURE USER JOURNEY WALKTHROUGH
                </div>
                <h3 className="text-lg font-bold text-[#172033] mt-0.5">
                  The 2.5-Minute &ldquo;Second-Year B.Tech CSE Student&rdquo; Experience
                </h3>
              </div>
              {onTriggerSignatureExperience && (
                <button
                  type="button"
                  onClick={onTriggerSignatureExperience}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F766E] hover:bg-[#0F766E]/90 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Load 2nd-Year B.Tech Profile in Live Radar</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {SIGNATURE_PRODUCT_EXPERIENCE.map((step) => (
                <div
                  key={step.stepNumber}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-[#4338CA]">STEP 0{step.stepNumber}</span>
                      <span className="text-[#64748B]">{step.timeElapsed}</span>
                    </div>
                    <h4 className="text-sm font-bold text-[#172033]">{step.phaseTitle}</h4>
                    <p className="text-xs text-[#64748B] leading-relaxed">{step.userAction}</p>
                    <div className="p-2.5 rounded bg-white border border-[#E2E8F0] text-xs text-[#172033]">
                      <span className="font-semibold text-[#0F766E]">System Response: </span>
                      {step.systemIntelligenceResponse}
                    </div>
                  </div>
                  <div className="pt-2 border-t border-[#E2E8F0] text-[11px] text-amber-800">
                    <span className="font-semibold">Why Competitors Fail: </span>
                    {step.whyCompetitorsFailHere}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODULE F: P0-P3 FEATURE PRIORITIZATION FRAMEWORK */}
      {activeStudioTab === 'roadmap' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                F. Feature Prioritization Roadmap (P0–P3)
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Filter or interactively re-prioritize roadmap features across Engineering Complexity,
                Data Dependency, and Measurable Success Metrics.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-[#64748B]" />
              {(['ALL', 'P0', 'P1', 'P2', 'P3'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setRoadmapPriorityFilter(tier)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold cursor-pointer border ${
                    roadmapPriorityFilter === tier
                      ? 'bg-[#4338CA] text-white border-[#4338CA]'
                      : 'bg-[#FAFAFC] text-[#172033] border-[#E2E8F0]'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {displayedRoadmap.map((feat) => (
              <div
                key={feat.id}
                className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <select
                      value={feat.effectivePriority}
                      onChange={(e) =>
                        setCustomPriorityOverrides((prev) => ({
                          ...prev,
                          [feat.id]: e.target.value as 'P0' | 'P1' | 'P2' | 'P3',
                        }))
                      }
                      aria-label={`Change priority for ${feat.featureTitle}`}
                      className={`text-xs font-mono font-bold px-2.5 py-1 rounded border cursor-pointer ${
                        feat.effectivePriority === 'P0'
                          ? 'bg-[#4338CA] text-white border-[#4338CA]'
                          : feat.effectivePriority === 'P1'
                          ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                          : 'bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      <option value="P0">P0 (Must-Have MVP)</option>
                      <option value="P1">P1 (Early Differentiator)</option>
                      <option value="P2">P2 (Growth Expansion)</option>
                      <option value="P3">P3 (Post-Validation)</option>
                    </select>
                    <h4 className="text-base font-bold text-[#172033]">{feat.featureTitle}</h4>
                  </div>
                  <div className="text-xs font-mono text-[#64748B]">
                    Complexity: <strong className="text-[#172033]">{feat.engineeringComplexity}</strong> ·
                    Maint: <strong className="text-[#172033]">{feat.ongoingMaintenanceCost}</strong>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2 border-t border-[#E2E8F0]">
                  <div>
                    <div className="font-semibold text-[#172033] mb-0.5">User Problem Solved</div>
                    <p className="text-[#64748B] leading-relaxed">{feat.userProblemSolved}</p>
                  </div>
                  <div>
                    <div className="font-semibold text-[#172033] mb-0.5">Competitive Rationale</div>
                    <p className="text-[#64748B] leading-relaxed">{feat.competitiveRationale}</p>
                  </div>
                  <div>
                    <div className="font-semibold text-[#0F766E] mb-0.5">
                      Measurable Success Metric
                    </div>
                    <p className="text-[#172033] font-medium leading-relaxed">
                      {feat.measurableSuccessMetric}
                    </p>
                    <div className="text-[11px] text-[#64748B] mt-1">
                      Data Dependency: {feat.dataDependency}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODULE G: VALIDATION EXPERIMENTS & 90-DAY METRICS */}
      {activeStudioTab === 'experiments' && (
        <div className="space-y-8">
          <div className="space-y-4">
            <h3 className="text-lg font-bold text-[#172033]">
              G1. 7 Low-Cost Product Validation Experiments
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {VALIDATION_EXPERIMENTS.map((exp) => (
                <div
                  key={exp.id}
                  className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3"
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-[#4338CA] font-bold">{exp.experimentCode}</span>
                    <span className="text-[#64748B]">{exp.timeAndEffortRequired}</span>
                  </div>
                  <h4 className="text-base font-bold text-[#172033]">{exp.title}</h4>
                  <p className="text-xs sm:text-sm text-[#172033] bg-[#FAFAFC] p-3 rounded-lg border border-[#E2E8F0]">
                    <span className="font-semibold">Hypothesis: </span>
                    {exp.hypothesis}
                  </p>
                  <div className="text-xs space-y-1.5 text-[#64748B]">
                    <div>
                      <strong className="text-[#172033]">Participants & Method: </strong>
                      {exp.targetParticipants} — {exp.method}
                    </div>
                    <div>
                      <strong className="text-[#172033]">Primary Metric: </strong>
                      {exp.primaryMetric}
                    </div>
                    <div>
                      <strong className="text-[#0F766E]">Supporting Threshold: </strong>
                      {exp.supportingResultThreshold}
                    </div>
                    <div>
                      <strong className="text-rose-700">Weakening Signal: </strong>
                      {exp.weakeningResultThreshold}
                    </div>
                    <div>
                      <strong className="text-[#4338CA]">Next Product Decision: </strong>
                      {exp.nextProductDecision}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 90-Day Metrics Framework */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <h3 className="text-lg font-bold text-[#172033]">
              G2. 90-Day Product Health & North-Star Metrics Framework
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {NINETY_DAY_METRICS_FRAMEWORK.map((group) => (
                <div
                  key={group.category}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-3"
                >
                  <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-bold">
                    {group.category}
                  </div>
                  <div className="space-y-3">
                    {group.metrics.map((m) => (
                      <div
                        key={m.name}
                        className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between font-bold text-[#172033]">
                          <span>{m.name}</span>
                          <span className="font-mono tabular-nums text-[#0F766E]">
                            D30: {m.day30Target} → D90: {m.day90Target}
                          </span>
                        </div>
                        <div className="text-[#64748B]">{m.formulaOrDefinition}</div>
                        <div className="text-[11px] text-[#4338CA]">{m.whyItMatters}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODULE H: SOURCE REGISTRY */}
      {activeStudioTab === 'sources' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                H. Traceable Research Source Registry ({filteredSources.length})
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Every platform capability and classification in this teardown is linked to a dated
                source record below.
              </p>
            </div>
            <select
              value={sourceEvidenceFilter}
              onChange={(e) => setSourceEvidenceFilter(e.target.value as 'ALL' | EvidenceBadge)}
              aria-label="Filter sources by evidence classification"
              className="text-xs sm:text-sm bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
            >
              <option value="ALL">All Evidence Classifications</option>
              <option value="Verified Official">Verified Official</option>
              <option value="Competitor Claim">Competitor Claim</option>
              <option value="Strategic Analysis">Strategic Analysis</option>
              <option value="Not Verified">Not Verified</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredSources.map((src) => (
              <div
                key={src.id}
                className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-mono text-[#64748B]">
                      {src.id} · Accessed {src.accessDate}
                    </div>
                    <h4 className="text-sm font-bold text-[#172033] mt-0.5">{src.title}</h4>
                  </div>
                  <span
                    className={`text-[11px] px-2.5 py-0.5 rounded border font-medium shrink-0 ${getEvidenceColorClasses(
                      src.evidenceBadge
                    )}`}
                  >
                    {src.evidenceBadge}
                  </span>
                </div>
                <p className="text-xs text-[#64748B] leading-relaxed">
                  {src.summaryOfWhatWasVerified}
                </p>
                <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between text-xs font-mono">
                  <span className="text-[#172033]">{src.organizationOrPlatform}</span>
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#4338CA] hover:underline"
                  >
                    <span>Inspect Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODULE I: RESEARCH QUALITY, TRUST CONTROLS & MONETIZATION */}
      {activeStudioTab === 'quality' && (
        <div className="space-y-8">
          {/* Epistemic Honesty & Evidence Breakdown */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                I1. Research Epistemic Quality & Evidence Audit (
                {RESEARCH_QUALITY_SUMMARY.totalMatrixCellsEvaluated} Matrix Evaluations)
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Strict separation between verified official platform features, competitor marketing
                claims, strategic hypotheses, and unverified attributes.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {RESEARCH_QUALITY_SUMMARY.breakdown.map((item) => (
                <div
                  key={item.category}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded border font-medium ${getEvidenceColorClasses(
                        item.badge
                      )}`}
                    >
                      {item.badge}
                    </span>
                    <span className="text-xl font-bold font-mono tabular-nums text-[#172033]">
                      {item.percentage}%
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#172033]">{item.category}</div>
                  <p className="text-[11px] text-[#64748B] leading-relaxed">{item.countNote}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 10-Point Trust & Data Quality Control System */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#172033]">
              I2. 10-Point Trust, Verification & Data-Quality Control System
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {TRUST_AND_DATA_QUALITY_SYSTEM.map((rule) => (
                <div
                  key={rule.id}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold text-[#0F766E]">
                      CONTROL #{rule.id} · {rule.category}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[#172033]">{rule.controlName}</h4>
                  <p className="text-[#64748B] leading-relaxed">{rule.mechanism}</p>
                  <div className="pt-2 border-t border-[#E2E8F0] flex flex-wrap justify-between gap-2 text-[11px]">
                    <span className="text-[#172033]">
                      <strong>UI Signal:</strong> {rule.uiIndicator}
                    </span>
                    <span className="font-mono text-[#4338CA]">{rule.slaOrThreshold}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Monetization Evaluation */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#172033]">
              I3. Monetization Model & Student-Trust Alignment
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {MONETIZATION_EVALUATION.map((mon) => (
                <div
                  key={mon.id}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#4338CA]">{mon.stageFit}</span>
                    <span
                      className={`px-2 py-0.5 rounded border font-medium ${
                        mon.trustImpact.includes('Reject')
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                      }`}
                    >
                      Trust: {mon.trustImpact}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[#172033]">{mon.modelName}</h4>
                  <p className="text-[#64748B] leading-relaxed">{mon.recommendation}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
