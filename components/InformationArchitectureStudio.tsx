'use client';

import React, { useState, useMemo } from 'react';
import {
  FolderTree,
  Table2,
  Compass,
  GitBranch,
  FileSpreadsheet,
  ShieldCheck,
  Layers,
  Search,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Lock,
  Globe,
  Smartphone,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Info,
} from 'lucide-react';
import {
  ROUTE_REGISTRY,
  computeRouteRegistryAudit,
  SitemapGroup,
  RouteAccessLevel,
  RouteMvpStatus,
  SeoIndexability,
  PageTemplateType,
  RouteRegistryEntry,
} from '@/lib/route-registry';
import {
  CODEBASE_AUDIT_FINDINGS,
  CATEGORY_TAXONOMY_PILLARS,
  NAVIGATION_SYSTEM_SPEC,
  CRITICAL_PAGE_FLOWS,
  SEO_AND_SHARING_POLICY,
} from '@/lib/navigation-architecture-data';

type IaStudioModule =
  | 'sitemap'
  | 'registry'
  | 'navigation'
  | 'flows'
  | 'specs'
  | 'audit'
  | 'roadmap';

interface InformationArchitectureStudioProps {
  activeBrandName: string;
  onNavigateToLiveSurface?: (target: {
    tab:
      | 'discover'
      | 'collections'
      | 'tracker'
      | 'passport'
      | 'design'
      | 'ia'
      | 'research'
      | 'competitive'
      | 'brand'
      | 'ingestion'
      | 'admin';
    lens?:
      | 'all'
      | 'recommended'
      | 'closing_soon'
      | 'just_discovered'
      | 'first_year'
      | 'no_experience'
      | 'recurring';
    openDrawerId?: string;
  }) => void;
}

const SITEMAP_GROUPS_ORDER: SitemapGroup[] = [
  'Opportunity Discovery & Taxonomy',
  'User Workspace (/me)',
  'Public & Trust Pages',
  'Administrative Console (/admin)',
  'Partners & Institutions (/partners)',
  'Strategy & Governance Studios (/internal)',
];

function getMvpStatusBadgeClasses(status: RouteMvpStatus): string {
  switch (status) {
    case 'Existing & Verified in App':
      return 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25';
    case 'Implemented Now (Prompt 5)':
      return 'bg-[#4338CA]/10 text-[#4338CA] border-[#4338CA]/25';
    case 'Interactive Prototype Only':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Deferred (Post-MVP)':
      return 'bg-slate-100 text-slate-600 border-slate-300';
  }
}

export default function InformationArchitectureStudio({
  activeBrandName,
  onNavigateToLiveSurface,
}: InformationArchitectureStudioProps) {
  const [activeModule, setActiveModule] = useState<IaStudioModule>('sitemap');

  // Shared selected route for Sitemap Explorer (Module 1) & Page Spec Viewer (Module 5)
  const [selectedRouteId, setSelectedRouteId] = useState<string>(ROUTE_REGISTRY[0].id);

  // Module 1: Expandable Sitemap groups
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    'Opportunity Discovery & Taxonomy': true,
    'User Workspace (/me)': true,
    'Public & Trust Pages': true,
    'Administrative Console (/admin)': true,
    'Partners & Institutions (/partners)': true,
    'Strategy & Governance Studios (/internal)': true,
  });

  // Module 2: Route Registry Filters
  const [registrySearchQuery, setRegistrySearchQuery] = useState('');
  const [registryGroupFilter, setRegistryGroupFilter] = useState<'ALL' | SitemapGroup>('ALL');
  const [registryAccessFilter, setRegistryAccessFilter] = useState<'ALL' | RouteAccessLevel>('ALL');
  const [registryMvpFilter, setRegistryMvpFilter] = useState<'ALL' | RouteMvpStatus>('ALL');
  const [registrySeoFilter, setRegistrySeoFilter] = useState<'ALL' | SeoIndexability>('ALL');
  const [registryTemplateFilter, setRegistryTemplateFilter] = useState<'ALL' | PageTemplateType>('ALL');

  // Module 3: Session-only navigation planning simulator
  const [simulatedNavMode, setSimulatedNavMode] = useState<'desktop' | 'mobile' | 'internal'>('desktop');

  // Module 4: Selected Critical Flow
  const [selectedFlowCode, setSelectedFlowCode] = useState<string>(CRITICAL_PAGE_FLOWS[0].flowCode);

  // Live computed audit metrics (zero hardcoded numbers)
  const auditReport = useMemo(() => computeRouteRegistryAudit(ROUTE_REGISTRY), []);

  const selectedRoute: RouteRegistryEntry = useMemo(() => {
    return ROUTE_REGISTRY.find((r) => r.id === selectedRouteId) || ROUTE_REGISTRY[0];
  }, [selectedRouteId]);

  const filteredRegistryRoutes = useMemo(() => {
    return ROUTE_REGISTRY.filter((r) => {
      if (registryGroupFilter !== 'ALL' && r.sitemapGroup !== registryGroupFilter) return false;
      if (registryAccessFilter !== 'ALL' && r.accessLevel !== registryAccessFilter) return false;
      if (registryMvpFilter !== 'ALL' && r.mvpStatus !== registryMvpFilter) return false;
      if (registrySeoFilter !== 'ALL' && r.seoIndexability !== registrySeoFilter) return false;
      if (registryTemplateFilter !== 'ALL' && r.pageTemplate !== registryTemplateFilter) {
        return false;
      }
      if (registrySearchQuery.trim()) {
        const q = registrySearchQuery.toLowerCase();
        const inPath = r.path.toLowerCase().includes(q);
        const inName = r.pageName.toLowerCase().includes(q);
        const inPurpose = r.purpose.toLowerCase().includes(q);
        if (!inPath && !inName && !inPurpose) return false;
      }
      return true;
    });
  }, [
    registryGroupFilter,
    registryAccessFilter,
    registryMvpFilter,
    registrySeoFilter,
    registryTemplateFilter,
    registrySearchQuery,
  ]);

  const selectedFlow = useMemo(() => {
    return (
      CRITICAL_PAGE_FLOWS.find((f) => f.flowCode === selectedFlowCode) ||
      CRITICAL_PAGE_FLOWS[0]
    );
  }, [selectedFlowCode]);

  const incomingLinksForSelectedRoute = useMemo(() => {
    return ROUTE_REGISTRY.filter((r) => r.outgoingLinks.includes(selectedRoute.path));
  }, [selectedRoute]);

  const toggleGroupExpand = (group: string) => {
    setExpandedGroups((prev) => ({ ...prev, [group]: !prev[group] }));
  };

  const modulesList: {
    id: IaStudioModule;
    num: string;
    label: string;
    icon: React.ReactNode;
  }[] = [
    { id: 'sitemap', num: '1', label: 'Interactive Sitemap Explorer', icon: <FolderTree className="w-4 h-4" /> },
    { id: 'registry', num: '2', label: 'Route Registry Table', icon: <Table2 className="w-4 h-4" /> },
    { id: 'navigation', num: '3', label: 'Navigation & Taxonomy Designer', icon: <Compass className="w-4 h-4" /> },
    { id: 'flows', num: '4', label: '7 Critical Page Flows', icon: <GitBranch className="w-4 h-4" /> },
    { id: 'specs', num: '5', label: 'Page Specification Viewer', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'audit', num: '6', label: 'Coverage & Readiness Audit', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'roadmap', num: '7', label: 'MVP vs. Future Delivery Map', icon: <Layers className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-8 text-[#172033]">
      {/* Studio Top Header & Live Audit Summary Strip */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
              INFORMATION ARCHITECTURE, SITEMAP & NAVIGATION STUDIO · PROMPT 5
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033]">
              Complete Route Architecture & Navigation Hierarchy for {activeBrandName}
            </h2>
            <p className="text-sm sm:text-base text-[#64748B] leading-relaxed">
              Opportunity-first discovery without signup walls, single-source-of-truth workspace
              tracking, strict separation between student navigation and internal strategy studios,
              and dynamic referential integrity checks across every defined route.
            </p>
          </div>

          {/* Dynamic Computed Readiness Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5 shrink-0 font-mono text-xs">
            <div className="p-3 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0]">
              <div className="text-[#64748B] text-[11px]">Total Defined Routes</div>
              <div className="text-lg font-bold tabular-nums text-[#172033]">
                {auditReport.totalRoutes}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#0F766E]/8 border border-[#0F766E]/25">
              <div className="text-[#0F766E] text-[11px]">Live in App Today</div>
              <div className="text-lg font-bold tabular-nums text-[#0F766E]">
                {auditReport.existingAndVerifiedCount + auditReport.implementedNowCount}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#4338CA]/8 border border-[#4338CA]/25">
              <div className="text-[#4338CA] text-[11px]">Public SEO Indexable</div>
              <div className="text-lg font-bold tabular-nums text-[#4338CA]">
                {auditReport.publicIndexableCount + auditReport.conditionalIndexCount}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0]">
              <div className="text-[#64748B] text-[11px]">Broken Route Links</div>
              <div className="text-lg font-bold tabular-nums text-[#0F766E]">
                {auditReport.brokenOutgoingReferences.length +
                  auditReport.brokenParentReferences.length +
                  auditReport.duplicatePathCollisions.length}
              </div>
            </div>
          </div>
        </div>

        {/* Module Navigation Tabs (1-7) */}
        <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap gap-2">
          {modulesList.map((mod) => {
            const isActive = activeModule === mod.id;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveModule(mod.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer border ${
                  isActive
                    ? 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                    : 'bg-[#FAFAFC] text-[#172033] border-[#E2E8F0] hover:border-[#4338CA]/40'
                }`}
              >
                <span className="font-mono text-xs opacity-75">M{mod.num}.</span>
                {mod.icon}
                <span>{mod.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =====================================================================
          MODULE 1: INTERACTIVE SITEMAP EXPLORER
         ===================================================================== */}
      {activeModule === 'sitemap' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Tree: Expandable Sitemap Groups */}
          <div className="lg:col-span-5 space-y-3">
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#172033]">
                  Hierarchical Sitemap Tree ({ROUTE_REGISTRY.length} Routes)
                </h3>
                <p className="text-xs text-[#64748B]">
                  Expand any route group and select a page to inspect its architecture.
                </p>
              </div>
            </div>

            {SITEMAP_GROUPS_ORDER.map((groupName) => {
              const groupRoutes = ROUTE_REGISTRY.filter((r) => r.sitemapGroup === groupName);
              const isExpanded = expandedGroups[groupName] ?? true;
              return (
                <div
                  key={groupName}
                  className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroupExpand(groupName)}
                    className="w-full px-4 py-3 bg-[#FAFAFC] border-b border-[#E2E8F0] flex items-center justify-between text-left cursor-pointer hover:bg-slate-100/80 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-[#4338CA]" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#64748B]" />
                      )}
                      <span className="text-xs sm:text-sm font-bold text-[#172033]">
                        {groupName}
                      </span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#64748B]">
                      {groupRoutes.length} {groupRoutes.length === 1 ? 'route' : 'routes'}
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="divide-y divide-[#E2E8F0]">
                      {groupRoutes.map((route) => {
                        const isSelected = route.id === selectedRoute.id;
                        return (
                          <button
                            key={route.id}
                            type="button"
                            onClick={() => setSelectedRouteId(route.id)}
                            className={`w-full p-3.5 text-left transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                              isSelected
                                ? 'bg-[#4338CA]/6 border-l-4 border-l-[#4338CA]'
                                : 'hover:bg-[#FAFAFC]'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="font-mono text-xs font-bold text-[#4338CA]">
                                {route.path}
                              </div>
                              <div className="text-xs sm:text-sm font-semibold text-[#172033]">
                                {route.pageName}
                              </div>
                              <div className="text-[11px] text-[#64748B]">
                                {route.accessLevel}
                              </div>
                            </div>
                            <span
                              className={`text-[10px] font-mono px-2 py-0.5 rounded border shrink-0 ${getMvpStatusBadgeClasses(
                                route.mvpStatus
                              )}`}
                            >
                              {route.mvpStatus === 'Existing & Verified in App'
                                ? 'Live MVP'
                                : route.mvpStatus === 'Implemented Now (Prompt 5)'
                                ? 'Live Now'
                                : 'Deferred'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right Panel: Selected Sitemap Node Summary */}
          <div className="lg:col-span-7">
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6 sticky top-20">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-[#4338CA] font-semibold">
                    {selectedRoute.sitemapGroup} · {selectedRoute.breadcrumb.join(' → ')}
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-[#172033]">
                    {selectedRoute.pageName}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-mono">
                    <span className="px-2.5 py-0.5 rounded bg-slate-100 text-[#172033] font-bold">
                      Route: {selectedRoute.path}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded border font-semibold ${getMvpStatusBadgeClasses(
                        selectedRoute.mvpStatus
                      )}`}
                    >
                      {selectedRoute.mvpStatus}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {selectedRoute.currentAppImplementation.liveViewTarget &&
                    onNavigateToLiveSurface && (
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateToLiveSurface(
                            selectedRoute.currentAppImplementation.liveViewTarget!
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <span>Open Live View in App</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setActiveModule('specs')}
                    className="px-3 py-2 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] hover:border-[#4338CA] text-xs font-semibold text-[#172033] cursor-pointer"
                  >
                    Full Page Spec →
                  </button>
                </div>
              </div>

              <div className="space-y-2 text-xs sm:text-sm">
                <div className="font-semibold text-[#172033]">Page Purpose</div>
                <p className="text-[#64748B] leading-relaxed">{selectedRoute.purpose}</p>
              </div>

              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] text-xs space-y-2">
                <div className="font-mono uppercase font-bold text-[#0F766E]">
                  Current Codebase Implementation Reality
                </div>
                <p className="text-[#172033] leading-relaxed">
                  <strong>{selectedRoute.currentAppImplementation.mechanism}:</strong>{' '}
                  {selectedRoute.currentAppImplementation.implementationNote}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5">
                  <div className="font-bold text-[#172033]">Access & SEO Policy</div>
                  <div className="text-[#64748B]">
                    <strong>Access:</strong> {selectedRoute.accessLevel}
                  </div>
                  <div className="text-[#64748B]">
                    <strong>SEO:</strong> {selectedRoute.seoIndexability}
                  </div>
                  <div className="text-[11px] text-[#4338CA] pt-1">
                    {selectedRoute.seoAndSharingPolicy}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5">
                  <div className="font-bold text-[#172033]">Entry Points & Outgoing Links</div>
                  <div className="text-[#64748B]">
                    <strong>Entry Points:</strong> {selectedRoute.entryPoints.join(' · ')}
                  </div>
                  <div className="text-[#64748B] pt-1">
                    <strong>Outgoing Links ({selectedRoute.outgoingLinks.length}):</strong>{' '}
                    <span className="font-mono text-[#4338CA]">
                      {selectedRoute.outgoingLinks.join(', ')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="font-bold text-[#172033]">Main User Actions on This Surface</div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {selectedRoute.mainActions.map((act, i) => (
                    <li
                      key={i}
                      className="p-2.5 rounded bg-[#FAFAFC] border border-[#E2E8F0] text-[#172033]"
                    >
                      ✓ {act}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 2: ROUTE REGISTRY TABLE
         ===================================================================== */}
      {activeModule === 'registry' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#172033]">
                  2. Canonical Route Registry ({filteredRegistryRoutes.length} of{' '}
                  {ROUTE_REGISTRY.length} Routes)
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B]">
                  Single source of truth (`lib/route-registry.ts`). Click any row to inspect its
                  full page specification or jump to the live view.
                </p>
              </div>

              <div className="relative w-full lg:w-72">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={registrySearchQuery}
                  onChange={(e) => setRegistrySearchQuery(e.target.value)}
                  placeholder="Search path, page name, purpose..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg text-[#172033]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              <select
                value={registryGroupFilter}
                onChange={(e) =>
                  setRegistryGroupFilter(e.target.value as 'ALL' | SitemapGroup)
                }
                aria-label="Filter by Sitemap Group"
                className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Sitemap Groups</option>
                {SITEMAP_GROUPS_ORDER.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>

              <select
                value={registryAccessFilter}
                onChange={(e) =>
                  setRegistryAccessFilter(e.target.value as 'ALL' | RouteAccessLevel)
                }
                aria-label="Filter by Access Level"
                className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Access Levels</option>
                <option value="Public (Anonymous Allowed)">Public (Anonymous)</option>
                <option value="Progressive Workspace (Local-First + Optional Google Auth Sync)">
                  Progressive Workspace
                </option>
                <option value="Authenticated Admin (Firestore RBAC isAdmin)">
                  Admin (Firestore RBAC)
                </option>
                <option value="Authenticated Institutional Partner (Deferred RBAC)">
                  Partner (Deferred)
                </option>
                <option value="Internal Planning Studio (Non-Student Product Strategy)">
                  Internal Studio
                </option>
              </select>

              <select
                value={registryMvpFilter}
                onChange={(e) => setRegistryMvpFilter(e.target.value as 'ALL' | RouteMvpStatus)}
                aria-label="Filter by MVP Status"
                className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Delivery Statuses</option>
                <option value="Existing & Verified in App">Existing & Verified</option>
                <option value="Implemented Now (Prompt 5)">Implemented Now</option>
                <option value="Deferred (Post-MVP)">Deferred (Post-MVP)</option>
              </select>

              <select
                value={registrySeoFilter}
                onChange={(e) => setRegistrySeoFilter(e.target.value as 'ALL' | SeoIndexability)}
                aria-label="Filter by SEO Indexability"
                className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All SEO Policies</option>
                <option value="Indexable (Public Canonical)">Indexable (Public)</option>
                <option value="Conditional Index (NoIndex on Expire / 410 on Fraud)">
                  Conditional Index
                </option>
                <option value="NoIndex (Private Workspace / Admin / Internal Studio)">
                  NoIndex (Private / Internal)
                </option>
              </select>

              <select
                value={registryTemplateFilter}
                onChange={(e) =>
                  setRegistryTemplateFilter(e.target.value as 'ALL' | PageTemplateType)
                }
                aria-label="Filter by Page Template"
                className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Page Templates</option>
                <option value="Discovery Feed + Filter Shell">Discovery Feed Shell</option>
                <option value="Contextual Detail Drawer / Canonical Share View">
                  Detail Drawer / Permalink
                </option>
                <option value="Taxonomy & Cohort Landing">Taxonomy & Cohort</option>
                <option value="Personal Workspace & Tracker">Personal Workspace</option>
                <option value="Public Trust & Policy Document">Public Trust Doc</option>
                <option value="Admin Verification Queue & Form">Admin Queue</option>
                <option value="Institutional Partner Portal">Partner Portal</option>
                <option value="Internal Strategy & Governance Studio">Internal Studio</option>
              </select>
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs min-w-[1050px]">
                <thead>
                  <tr className="bg-[#FAFAFC] border-b border-[#E2E8F0] font-mono text-[11px] uppercase text-[#64748B]">
                    <th className="py-3.5 px-4">Path & ID</th>
                    <th className="py-3.5 px-4">Page Name & Group</th>
                    <th className="py-3.5 px-3">Template & Parent</th>
                    <th className="py-3.5 px-3">Access Level</th>
                    <th className="py-3.5 px-3">SEO Indexability</th>
                    <th className="py-3.5 px-3">MVP Status</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredRegistryRoutes.map((route) => (
                    <tr key={route.id} className="hover:bg-[#FAFAFC] transition-colors">
                      <td className="py-3.5 px-4 font-mono">
                        <div className="font-bold text-[#4338CA]">{route.path}</div>
                        <div className="text-[11px] text-[#64748B]">{route.id}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#172033]">{route.pageName}</div>
                        <div className="text-[11px] text-[#64748B]">{route.sitemapGroup}</div>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="text-[#172033]">{route.pageTemplate}</div>
                        <div className="font-mono text-[11px] text-[#64748B]">
                          Parent: {route.parentRoute || 'Root (None)'}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-[#64748B] max-w-[180px]">
                        {route.accessLevel}
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded font-mono text-[11px] ${
                            route.seoIndexability.includes('NoIndex')
                              ? 'bg-slate-100 text-slate-700'
                              : 'bg-[#0F766E]/10 text-[#0F766E]'
                          }`}
                        >
                          {route.seoIndexability}
                        </span>
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded border font-mono text-[11px] font-semibold ${getMvpStatusBadgeClasses(
                            route.mvpStatus
                          )}`}
                        >
                          {route.mvpStatus}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRouteId(route.id);
                            setActiveModule('specs');
                          }}
                          className="px-2.5 py-1 rounded bg-[#FAFAFC] border border-[#E2E8F0] hover:border-[#4338CA] text-[#172033] font-semibold cursor-pointer"
                        >
                          Spec
                        </button>
                        {route.currentAppImplementation.liveViewTarget &&
                          onNavigateToLiveSurface && (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigateToLiveSurface(
                                  route.currentAppImplementation.liveViewTarget!
                                )
                              }
                              className="px-2.5 py-1 rounded bg-[#4338CA] text-white font-semibold cursor-pointer"
                            >
                              Live View →
                            </button>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 3: NAVIGATION & TAXONOMY DESIGNER
         ===================================================================== */}
      {activeModule === 'navigation' && (
        <div className="space-y-8">
          {/* Interactive Viewport / Audience Navigation Inspector */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#172033]">
                  3A. Desktop, Mobile & Internal Strategy Navigation Architecture
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B]">
                  Demonstrates how student discovery navigation stays compact (5 top-level links)
                  while internal strategy studios and admin moderation remain cleanly separated.
                </p>
              </div>
              <div className="flex items-center gap-1.5 p-1 bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg text-xs">
                {(
                  [
                    { id: 'desktop', label: 'Desktop Top Bar' },
                    { id: 'mobile', label: 'Mobile Compact Bar' },
                    { id: 'internal', label: 'Internal Strategy Sub-Bar' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setSimulatedNavMode(mode.id)}
                    className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                      simulatedNavMode === mode.id
                        ? 'bg-[#4338CA] text-white'
                        : 'text-[#64748B] hover:text-[#172033]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {NAVIGATION_SYSTEM_SPEC.filter((zone) =>
              simulatedNavMode === 'desktop'
                ? zone.id === 'nav-desktop-primary'
                : simulatedNavMode === 'mobile'
                ? zone.id === 'nav-mobile-compact'
                : zone.id === 'nav-internal-governance'
            ).map((zone) => (
              <div key={zone.id} className="space-y-4">
                <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-mono font-bold text-[#4338CA]">{zone.zoneName}</span>
                    <span className="text-[#64748B] ml-2">· Audience: {zone.targetAudience}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#0F766E]">
                    All {zone.items.length} links verified in live header
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {zone.items.map((item) => (
                    <div
                      key={item.label}
                      className="p-4 rounded-xl bg-white border border-[#E2E8F0] space-y-2 flex flex-col justify-between text-xs"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between font-mono">
                          <span className="font-bold text-sm text-[#172033]">{item.label}</span>
                          <span className="text-[#4338CA]">{item.targetPath}</span>
                        </div>
                        <p className="text-[#64748B] leading-relaxed">{item.purpose}</p>
                        <div className="text-[11px] text-[#0F766E]">
                          <strong>Why Here:</strong> {item.whyIncludedHere}
                        </div>
                      </div>

                      {onNavigateToLiveSurface && (
                        <div className="pt-2 border-t border-[#E2E8F0]">
                          <button
                            type="button"
                            onClick={() =>
                              onNavigateToLiveSurface({
                                tab: item.liveTab,
                                lens: item.liveLens,
                              })
                            }
                            className="text-xs font-semibold text-[#4338CA] hover:underline cursor-pointer inline-flex items-center gap-1"
                          >
                            <span>Test Destination ({item.label})</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  {zone.navigationBehaviors.map((beh) => (
                    <div
                      key={beh.behaviorName}
                      className="p-3.5 rounded-lg bg-[#0F766E]/6 border border-[#0F766E]/25 text-xs space-y-1"
                    >
                      <div className="font-bold text-[#0F766E]">{beh.behaviorName}</div>
                      <p className="text-[#172033] leading-relaxed">{beh.specification}</p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* 4-Pillar Category Taxonomy */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                3B. 4-Pillar Category Grouping & Anti-Misrepresentation Taxonomy
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Rather than putting 13 separate category links in the top navbar, {activeBrandName}{' '}
                organizes all 13 opportunity types into 4 scannable pillars with strict labelling
                guardrails.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {CATEGORY_TAXONOMY_PILLARS.map((pillar) => (
                <div
                  key={pillar.id}
                  className="p-5 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2.5"
                >
                  <h4 className="text-sm font-bold text-[#172033]">{pillar.pillarName}</h4>
                  <div className="font-mono text-[#4338CA] font-semibold">
                    Includes: {pillar.includedCategories.join(' · ')}
                  </div>
                  <p className="text-[#64748B] leading-relaxed">{pillar.whyGroupedTogether}</p>
                  <div className="p-2.5 rounded bg-amber-50/70 border border-amber-200 text-amber-950">
                    <strong>Strict Labelling Rule: </strong>
                    {pillar.strictLabellingRule}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 4: PAGE RELATIONSHIP & 7 CRITICAL USER FLOWS EXPLORER
         ===================================================================== */}
      {activeModule === 'flows' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                4. Page Relationship Map & 7 Critical User Flows (Flows A–G)
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Select any critical flow below to trace its route transitions, state persistence,
                permission boundaries, and context-recovery guarantees.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {CRITICAL_PAGE_FLOWS.map((fl) => {
                const isSelected = fl.flowCode === selectedFlow.flowCode;
                return (
                  <button
                    key={fl.flowCode}
                    type="button"
                    onClick={() => setSelectedFlowCode(fl.flowCode)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#4338CA] text-white border-[#4338CA]'
                        : 'bg-[#FAFAFC] text-[#172033] border-[#E2E8F0] hover:border-[#4338CA]/40'
                    }`}
                  >
                    {fl.flowCode}: {fl.flowTitle}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
              <div className="space-y-1">
                <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
                  {selectedFlow.flowCode} · PRIMARY PERSONA: {selectedFlow.primaryPersona}
                </div>
                <h4 className="text-xl font-bold text-[#172033]">{selectedFlow.flowTitle}</h4>
                <div className="text-xs text-[#64748B]">
                  <strong>Auth Requirement:</strong> {selectedFlow.authRequirement}
                </div>
              </div>

              {onNavigateToLiveSurface && (
                <button
                  type="button"
                  onClick={() => onNavigateToLiveSurface(selectedFlow.liveTestTarget)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0F766E]/90 text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  <span>{selectedFlow.liveTestActionLabel}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {selectedFlow.steps.map((st) => (
                <div
                  key={st.stepOrder}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="px-2 py-0.5 rounded bg-[#4338CA] text-white font-bold">
                      STEP 0{st.stepOrder}
                    </span>
                    <span className="font-bold text-[#4338CA]">{st.routePath}</span>
                  </div>
                  <div className="font-bold text-sm text-[#172033]">{st.pageOrSurface}</div>
                  <div>
                    <strong className="text-[#172033]">User Action: </strong>
                    <span className="text-[#64748B]">{st.userAction}</span>
                  </div>
                  <div className="p-2.5 rounded bg-white border border-[#E2E8F0] text-[#0F766E]">
                    <strong className="text-[#172033]">State & Persistence: </strong>
                    {st.stateChangeAndPersistence}
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-[#0F766E]/6 border border-[#0F766E]/25 text-xs">
              <strong className="text-[#0F766E]">
                Context Preservation & Recovery Guarantee:{' '}
              </strong>
              <span className="text-[#172033]">{selectedFlow.recoveryAndContextPreservation}</span>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 5: PAGE SPECIFICATION VIEWER
         ===================================================================== */}
      {activeModule === 'specs' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                5. Detailed Page Specification Viewer
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Select any route in the architecture to inspect its information hierarchy, data
                dependencies, empty/error states, and accessibility requirements.
              </p>
            </div>
            <select
              value={selectedRoute.id}
              onChange={(e) => setSelectedRouteId(e.target.value)}
              aria-label="Select route to inspect specification"
              className="text-xs sm:text-sm bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3.5 py-2 text-[#172033] font-medium"
            >
              {ROUTE_REGISTRY.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.path} — {r.pageName}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
              <div>
                <div className="text-xs font-mono text-[#4338CA] font-bold">
                  {selectedRoute.path} · {selectedRoute.pageTemplate}
                </div>
                <h4 className="text-2xl font-bold text-[#172033] mt-0.5">
                  {selectedRoute.pageName}
                </h4>
              </div>
              <span
                className={`text-xs font-mono font-semibold px-3 py-1 rounded border ${getMvpStatusBadgeClasses(
                  selectedRoute.mvpStatus
                )}`}
              >
                {selectedRoute.mvpStatus}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-bold text-[#4338CA]">User Need Solved</div>
                <p className="text-[#172033] leading-relaxed">{selectedRoute.userNeedSolved}</p>
              </div>
              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-bold text-[#0F766E]">Primary User Task</div>
                <p className="text-[#172033] leading-relaxed">{selectedRoute.primaryTask}</p>
              </div>
              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-bold text-[#172033]">Access Control & Primary User</div>
                <p className="text-[#64748B]">{selectedRoute.primaryUser}</p>
                <div className="font-mono text-[11px] text-[#4338CA] pt-1">
                  {selectedRoute.accessLevel}
                </div>
              </div>
            </div>

            {/* Information Hierarchy */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2">
                <div className="font-mono uppercase font-bold text-[#172033]">
                  Primary Visible Information Hierarchy
                </div>
                <ul className="space-y-1.5 text-[#172033]">
                  {selectedRoute.informationHierarchy.primaryVisible.map((item, i) => (
                    <li key={i}>• {item}</li>
                  ))}
                </ul>
              </div>

              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2">
                <div className="font-mono uppercase font-bold text-[#4338CA]">
                  Progressive Disclosure & Secondary Context
                </div>
                <ul className="space-y-1.5 text-[#64748B]">
                  {selectedRoute.informationHierarchy.progressiveDisclosure.map((item, i) => (
                    <li key={i}>• {item}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Empty, Loading & Error States */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-bold text-[#172033]">Empty State Behavior</div>
                <p className="text-[#64748B] leading-relaxed">
                  {selectedRoute.emptyLoadingErrorStates.emptyState}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-1">
                <div className="font-bold text-[#172033]">Loading State Behavior</div>
                <p className="text-[#64748B] leading-relaxed">
                  {selectedRoute.emptyLoadingErrorStates.loadingState}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-1">
                <div className="font-bold text-amber-900">Error / Unavailable / Expired State</div>
                <p className="text-[#172033] leading-relaxed">
                  {selectedRoute.emptyLoadingErrorStates.errorOrUnavailableState}
                </p>
              </div>
            </div>

            {/* Incoming/Outgoing Links, Data Dependencies, Analytics & Accessibility */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-[#E2E8F0] text-xs">
              <div className="space-y-2">
                <div>
                  <strong className="text-[#172033]">Incoming Route Links: </strong>
                  <span className="font-mono text-[#4338CA]">
                    {incomingLinksForSelectedRoute.length > 0
                      ? incomingLinksForSelectedRoute.map((r) => r.path).join(', ')
                      : 'Direct Entry / Root'}
                  </span>
                </div>
                <div>
                  <strong className="text-[#172033]">Outgoing Route Links: </strong>
                  <span className="font-mono text-[#0F766E]">
                    {selectedRoute.outgoingLinks.join(', ')}
                  </span>
                </div>
                <div>
                  <strong className="text-[#172033]">Data Dependencies: </strong>
                  <span className="text-[#64748B]">
                    {selectedRoute.dataDependencies.join(' · ')}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div>
                  <strong className="text-[#172033]">Accessibility Requirements: </strong>
                  <span className="text-[#64748B]">
                    {selectedRoute.accessibilityRequirements.join(' · ')}
                  </span>
                </div>
                <div>
                  <strong className="text-[#172033]">Candidate Analytics Events: </strong>
                  <span className="font-mono text-[#64748B]">
                    {selectedRoute.analyticsEvents.join(', ')}
                  </span>
                </div>
                {selectedRoute.unresolvedQuestions.length > 0 && (
                  <div className="text-amber-800">
                    <strong>Architectural Note: </strong>
                    {selectedRoute.unresolvedQuestions.join(' ')}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 6: COVERAGE, READINESS & CODEBASE AUDIT
         ===================================================================== */}
      {activeModule === 'audit' && (
        <div className="space-y-8">
          {/* Dynamic Computed Registry Audit Grid */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                6A. Live Computed Route Coverage & Referential Integrity Audit
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Every count below is computed dynamically from `computeRouteRegistryAudit(ROUTE_REGISTRY)`
                at render time.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs font-mono">
              <div className="p-3.5 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0]">
                <div className="text-[#64748B] text-[11px]">Total Defined</div>
                <div className="text-xl font-bold text-[#172033] mt-1">
                  {auditReport.totalRoutes}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0F766E]/8 border border-[#0F766E]/25">
                <div className="text-[#0F766E] text-[11px]">Existing & Verified</div>
                <div className="text-xl font-bold text-[#0F766E] mt-1">
                  {auditReport.existingAndVerifiedCount}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#4338CA]/8 border border-[#4338CA]/25">
                <div className="text-[#4338CA] text-[11px]">Implemented Now</div>
                <div className="text-xl font-bold text-[#4338CA] mt-1">
                  {auditReport.implementedNowCount}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0]">
                <div className="text-[#64748B] text-[11px]">Deferred (Partner)</div>
                <div className="text-xl font-bold text-[#172033] mt-1">
                  {auditReport.deferredCount}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0]">
                <div className="text-[#64748B] text-[11px]">Admin RBAC Routes</div>
                <div className="text-xl font-bold text-[#172033] mt-1">
                  {auditReport.adminAuthorizedCount}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#0F766E]/8 border border-[#0F766E]/25">
                <div className="text-[#0F766E] text-[11px]">Missing Specs / Collisions</div>
                <div className="text-xl font-bold text-[#0F766E] mt-1">
                  {auditReport.missingPageSpecsCount +
                    auditReport.duplicatePathCollisions.length +
                    auditReport.brokenOutgoingReferences.length}
                </div>
              </div>
            </div>
          </div>

          {/* 8 Codebase Audit Findings from Section 1 */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#172033]">
              6B. Codebase Architecture Audit Findings (Section 1 Verification)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {CODEBASE_AUDIT_FINDINGS.map((item) => (
                <div
                  key={item.questionNumber}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2"
                >
                  <div className="font-mono font-bold text-[#4338CA]">
                    AUDIT Q0{item.questionNumber}: {item.auditQuestion}
                  </div>
                  <p className="text-[#172033] leading-relaxed">{item.verifiedFinding}</p>
                  <div className="text-[11px] text-[#0F766E] font-medium">
                    <strong>Architectural Decision:</strong> {item.architecturalImplication}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* SEO, Sharing & Expired-Listing Policy */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#172033]">
              6C. Search Engine Indexing, Sharing & Expired-Listing Lifecycle Policy
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {SEO_AND_SHARING_POLICY.map((pol) => (
                <div
                  key={pol.surface}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5"
                >
                  <div className="font-mono font-bold text-[#4338CA]">{pol.indexPolicy}</div>
                  <div className="font-bold text-sm text-[#172033]">{pol.surface}</div>
                  <p className="text-[#64748B] leading-relaxed">{pol.rationale}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE 7: MVP VS. FUTURE DELIVERY ROADMAP
         ===================================================================== */}
      {activeModule === 'roadmap' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#172033]">
              7. Route Delivery Map: Live MVP vs. Future Institutional Phase
            </h3>
            <p className="text-xs sm:text-sm text-[#64748B]">
              Clearly separates routes that are live and verified in the current application from
              deferred Phase 2 institutional partner portals.
            </p>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-xs">
              {(
                [
                  'Existing & Verified in App',
                  'Implemented Now (Prompt 5)',
                  'Deferred (Post-MVP)',
                ] as RouteMvpStatus[]
              ).map((phase) => {
                const phaseRoutes = ROUTE_REGISTRY.filter((r) => r.mvpStatus === phase);
                return (
                  <div
                    key={phase}
                    className="p-5 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`px-2.5 py-1 rounded border font-mono font-bold ${getMvpStatusBadgeClasses(
                          phase
                        )}`}
                      >
                        {phase}
                      </span>
                      <span className="font-mono font-bold text-[#172033]">
                        {phaseRoutes.length} routes
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {phaseRoutes.map((r) => (
                        <div
                          key={r.id}
                          className="p-3 rounded-lg bg-white border border-[#E2E8F0] space-y-1"
                        >
                          <div className="font-mono font-bold text-[#4338CA]">{r.path}</div>
                          <div className="font-semibold text-[#172033]">{r.pageName}</div>
                          <p className="text-[11px] text-[#64748B]">
                            {r.currentAppImplementation.implementationNote}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
