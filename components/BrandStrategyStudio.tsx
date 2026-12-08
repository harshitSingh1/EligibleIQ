'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Sparkles,
  Globe,
  Shield,
  MessageSquare,
  Mail,
  Bell,
  Smartphone,
  Layout,
  Check,
} from 'lucide-react';
import {
  BRAND_CANDIDATES,
  NAMING_CRITERIA_WEIGHTS,
  ALTERNATIVE_TAGLINES,
  BRAND_VOICE_COMPARISONS,
  BRAND_ARCHITECTURE_MODULES,
  BRAND_COLOR_SYSTEM,
  AUDIENCE_VALIDATION_QUESTIONS,
  computeWeightedBrandScore,
  BrandCandidate,
} from '@/lib/brand-strategy-data';

interface BrandStrategyStudioProps {
  activeBrand: BrandCandidate;
  onSelectBrand: (candidate: BrandCandidate) => void;
  activeTagline: string;
  onSelectTagline: (tagline: string) => void;
  onNavigateToRadar: () => void;
}

/**
 * "The Opportunity Signal" SVG Mark (Section 7.2 & 7.3):
 * Two open arcs forming a continuous loop with a forward-moving signal point.
 * Recognizable at favicon (16px) and mobile-app icon sizes.
 */
export function OpportunitySignalLogo({
  size = 28,
  variant = 'color',
}: {
  size?: number;
  variant?: 'color' | 'mono-dark' | 'mono-light' | 'teal';
}) {
  const primaryStroke =
    variant === 'color'
      ? '#4338CA'
      : variant === 'teal'
      ? '#0F766E'
      : variant === 'mono-light'
      ? '#FFFFFF'
      : '#172033';

  const secondaryStroke =
    variant === 'color'
      ? '#0F766E'
      : variant === 'teal'
      ? '#4338CA'
      : variant === 'mono-light'
      ? '#CBD5E1'
      : '#475569';

  const signalDot =
    variant === 'color'
      ? '#F59E0B'
      : variant === 'teal'
      ? '#F59E0B'
      : variant === 'mono-light'
      ? '#FFFFFF'
      : '#172033';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Opportunity Signal brand mark"
      className="shrink-0"
    >
      {/* Outer continuous discovery arc */}
      <path
        d="M18 4C10.268 4 4 10.268 4 18C4 24.42 8.328 29.83 14.22 31.48"
        stroke={primaryStroke}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      {/* Inner returning loop arc */}
      <path
        d="M18 32C25.732 32 32 25.732 32 18C32 13.15 29.53 8.875 25.78 6.36"
        stroke={secondaryStroke}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      {/* Forward-moving signal trajectory */}
      <path
        d="M13 21L21.5 12.5"
        stroke={primaryStroke}
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Timely opportunity signal point */}
      <circle cx="24" cy="10" r="3.5" fill={signalDot} />
    </svg>
  );
}

export default function BrandStrategyStudio({
  activeBrand,
  onSelectBrand,
  activeTagline,
  onSelectTagline,
  onNavigateToRadar,
}: BrandStrategyStudioProps) {
  const [contextPreviewTab, setContextPreviewTab] = useState<
    'header' | 'email' | 'notification' | 'community' | 'icon'
  >('header');

  // Interactive Phase 3 User Validation Simulator state
  const [validationVotes, setValidationVotes] = useState<Record<string, number>>({
    maukaloop: 19,
    maukapulse: 14,
    nextnudge: 11,
    aheadwise: 8,
    avasar: 7,
    opentrail: 6,
    signalahead: 5,
    nxtmauka: 4,
  });
  const [votedIds, setVotedIds] = useState<string[]>([]);

  const handleCastValidationVote = (candidateId: string) => {
    if (votedIds.includes(candidateId)) return;
    setValidationVotes((prev) => ({
      ...prev,
      [candidateId]: (prev[candidateId] || 0) + 1,
    }));
    setVotedIds((prev) => [...prev, candidateId]);
  };

  return (
    <div className="space-y-10">
      {/* SECTION 1: BRAND FOUNDATION & INTERACTIVE WORKING IDENTITY HEADER */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-[#E2E8F0]">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span className="font-semibold text-[#4338CA]">
                Brand Naming, Identity &amp; Positioning Strategy v1.0
              </span>
              <span aria-hidden="true">·</span>
              <span>Pre-launch Validation Baseline</span>
              <span aria-hidden="true">·</span>
              <span>Recommended Working Identity: {activeBrand.name}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-bold text-[#172033] tracking-tight">
              You shouldn&rsquo;t have to hear about an opportunity after it&rsquo;s gone.
            </h1>
            <p className="text-sm sm:text-base text-[#64748B] leading-relaxed">
              Great opportunities shouldn&rsquo;t depend on being in the right WhatsApp group. Test
              all 8 shortlisted brand candidates, inspect the Opportunity Signal visual system, and
              preview how the identity performs in real student workflows before final trademark
              and domain clearance.
            </p>
          </div>

          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-5 shrink-0 flex flex-col justify-between gap-4 min-w-[270px]">
            <div className="flex items-center gap-3">
              <OpportunitySignalLogo size={36} variant="color" />
              <div>
                <div className="text-[11px] font-medium text-[#64748B]">
                  Active Platform Brand
                </div>
                <div className="font-display text-xl font-bold text-[#172033]">
                  {activeBrand.name}
                </div>
              </div>
            </div>
            <div className="text-xs text-[#64748B] border-t border-[#E2E8F0] pt-3">
              Tagline: <strong className="text-[#172033]">{activeTagline}</strong>
            </div>
            <button
              type="button"
              onClick={onNavigateToRadar}
              className="w-full px-4 py-2 text-xs font-semibold text-white bg-[#4338CA] hover:bg-[#3730A3] rounded-lg transition-colors"
            >
              Experience {activeBrand.name} Live in Feed →
            </button>
          </div>
        </div>

        {/* Brand Foundation Pillars (Purpose, Vision, Mission, Promise) */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-4 space-y-1.5">
            <div className="font-mono tabular-nums text-[#4338CA] font-semibold">
              01. Brand Purpose
            </div>
            <div className="font-display text-sm font-bold text-[#172033]">
              Help people discover possibilities they would otherwise miss.
            </div>
            <p className="text-[#64748B]">
              Ensure discovering opportunities does not depend on luck or personal connections.
            </p>
          </div>
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-4 space-y-1.5">
            <div className="font-mono tabular-nums text-[#0F766E] font-semibold">
              02. Brand Vision
            </div>
            <div className="font-display text-sm font-bold text-[#172033]">
              Timely access to opportunities that shape futures.
            </div>
            <p className="text-[#64748B]">
              Built for Indian college students, recent graduates, and early-career talent.
            </p>
          </div>
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-4 space-y-1.5">
            <div className="font-mono tabular-nums text-[#4338CA] font-semibold">
              03. Brand Mission
            </div>
            <div className="font-display text-sm font-bold text-[#172033]">
              Discover, verify eligibility, and notify in time to act.
            </div>
            <p className="text-[#64748B]">
              Continuously monitor trusted sources and match opportunities to student profiles.
            </p>
          </div>
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-4 space-y-1.5">
            <div className="font-mono tabular-nums text-[#0F766E] font-semibold">
              04. Brand Personality
            </div>
            <div className="font-display text-sm font-bold text-[#172033]">
              Like a well-informed senior who shares without gatekeeping.
            </div>
            <p className="text-[#64748B]">
              Informed, not overwhelmed; supported, not pressured; early, not late.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 2: SHORTLISTED BRAND CANDIDATES & WEIGHTED EVALUATION MATRIX (Sections 2, 3 & 4) */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-4">
          <div>
            <p className="text-xs font-semibold text-[#4338CA]">
              Weighted Naming Evaluation Framework (Section 2.2 &amp; Section 4)
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#172033] mt-0.5">
              01. Brand Name Shortlist &amp; Live Workspace Switcher
            </h2>
            <p className="text-xs text-[#64748B] mt-1">
              Click any candidate row to preview that brand identity across the entire platform,
              header, notifications, and context mockups.
            </p>
          </div>
          <div className="text-xs text-[#64748B] font-mono tabular-nums">
            8 Candidates · 7 Weighted Criteria (100% Total)
          </div>
        </div>

        {/* Criteria Weights Reference Bar */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#64748B] bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-4 py-3">
          <span className="font-semibold text-[#172033]">Evaluation Weights:</span>
          {NAMING_CRITERIA_WEIGHTS.map((c, idx) => (
            <React.Fragment key={c.key}>
              {idx > 0 && <span aria-hidden="true">·</span>}
              <span>
                {c.label}{' '}
                <strong className="font-mono tabular-nums text-[#172033]">{c.weight}%</strong>
              </span>
            </React.Fragment>
          ))}
        </div>

        {/* 8-Candidate Evaluation Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFAFC] text-[11px] font-semibold text-[#64748B]">
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Candidate Name &amp; Direction</th>
                <th className="py-3 px-4">Meaning Clarity</th>
                <th className="py-3 px-4">Distinctiveness</th>
                <th className="py-3 px-4">Emotional Appeal</th>
                <th className="py-3 px-4">Scalability</th>
                <th className="py-3 px-4 text-right">Weighted Score</th>
                <th className="py-3 px-4 text-right">Test in Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-xs">
              {BRAND_CANDIDATES.map((cand) => {
                const isSelected = activeBrand.id === cand.id;
                const score = computeWeightedBrandScore(cand);
                return (
                  <tr
                    key={cand.id}
                    onClick={() => {
                      onSelectBrand(cand);
                      onSelectTagline(cand.recommendedTagline);
                    }}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#DBEAFE]/35' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3.5 px-4 font-mono tabular-nums font-bold text-[#172033]">
                      #{cand.priority}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-display font-bold text-sm text-[#172033]">
                        {cand.name}
                      </div>
                      <div className="text-[#64748B]">{cand.direction}</div>
                    </td>
                    <td className="py-3.5 px-4 font-medium text-[#172033]">
                      {cand.meaningClarity}
                    </td>
                    <td className="py-3.5 px-4 text-[#64748B]">
                      {cand.distinctivenessPotential}
                    </td>
                    <td className="py-3.5 px-4 text-[#172033]">{cand.emotionalAppeal}</td>
                    <td className="py-3.5 px-4 text-[#172033]">{cand.scalability}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-[#4338CA]">
                      {score} / 10
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectBrand(cand);
                          onSelectTagline(cand.recommendedTagline);
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                          isSelected
                            ? 'bg-[#4338CA] text-white'
                            : 'bg-slate-100 text-[#172033] hover:bg-slate-200'
                        }`}
                      >
                        {isSelected ? 'Active Identity' : 'Preview Identity'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Selected Candidate Deep-Dive Breakdown */}
        <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            <div className="text-xs font-semibold text-[#4338CA]">
              Selected Candidate Dossier · Priority #{activeBrand.priority}
            </div>
            <h3 className="font-display text-2xl font-bold text-[#172033]">
              {activeBrand.name}
            </h3>
            <p className="text-xs text-[#64748B] leading-relaxed">{activeBrand.namingIdea}</p>
            <p className="text-xs text-[#172033] leading-relaxed">{activeBrand.whyItFits}</p>
            <div className="pt-2 border-t border-[#E2E8F0] text-xs">
              <strong className="text-[#172033]">Strategic Verdict:</strong>{' '}
              <span className="text-[#0F766E] font-medium">{activeBrand.initialVerdict}</span>
            </div>
          </div>

          <div className="lg:col-span-4 space-y-3 text-xs">
            <div>
              <div className="font-semibold text-[#15803D] mb-1.5">Key Strengths</div>
              <ul className="space-y-1 text-[#172033]">
                {activeBrand.strengths.map((s, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0 mt-0.5" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="pt-2">
              <div className="font-semibold text-[#F59E0B] mb-1.5">
                Validation &amp; Clearance Risks
              </div>
              <ul className="space-y-1 text-[#64748B]">
                {activeBrand.risks.map((r, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0 mt-0.5" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="lg:col-span-3 bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-3 text-xs">
            <div className="font-semibold text-[#172033]">
              Digital &amp; Handle Candidates (Unverified)
            </div>
            <div className="space-y-1 font-mono tabular-nums text-[#4338CA]">
              {activeBrand.domainCandidates.map((dom) => (
                <div key={dom} className="flex items-center justify-between">
                  <span>{dom}</span>
                  <span className="text-[10px] text-[#64748B]">Check Registrar</span>
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-[#E2E8F0]">
              <div className="text-[#64748B]">Target Social Handle</div>
              <div className="font-mono font-bold text-[#172033] mt-0.5">
                {activeBrand.handleCandidate}
              </div>
            </div>
            <div className="pt-2 border-t border-[#E2E8F0] space-y-1">
              <a
                href="https://tmrsearch.ipindia.gov.in/tmrpublicsearch/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#4338CA] hover:underline flex items-center gap-1 font-medium"
              >
                <span>IP India Trademark Public Search</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: PHASE 4 — TEST THE NAMES IN CONTEXT (Section 16.4 & Section 7 Logo Variants) */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-4">
          <div>
            <p className="text-xs font-semibold text-[#4338CA]">
              Phase 4 Validation Protocol · Section 7 &amp; Section 16
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#172033] mt-0.5">
              02. Test &ldquo;{activeBrand.name}&rdquo; in Real Student Contexts &amp; Logo Variants
            </h2>
            <p className="text-xs text-[#64748B] mt-1">
              A name that looks attractive in a table may not work as well in actual use. Inspect
              how {activeBrand.name} renders across all 6 logo variants and 5 touchpoints.
            </p>
          </div>

          {/* Context Switcher Buttons */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'header', label: 'Website Header', icon: Layout },
                { id: 'icon', label: '6 Logo Variants', icon: Smartphone },
                { id: 'email', label: 'Email Digest', icon: Mail },
                { id: 'notification', label: 'Alert Notification', icon: Bell },
                { id: 'community', label: 'Campus Group Share', icon: MessageSquare },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setContextPreviewTab(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                    contextPreviewTab === item.id
                      ? 'bg-white text-[#172033] shadow-xs font-semibold'
                      : 'text-[#64748B] hover:text-[#172033]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Context Mockup Viewport */}
        {contextPreviewTab === 'header' && (
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-6 space-y-6">
            <div className="text-xs text-[#64748B] font-medium">
              Context 1: Website Header &amp; Homepage Messaging Hierarchy (Section 5.3)
            </div>
            {/* Simulated Browser Header + Hero */}
            <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-6">
                <div className="flex items-center gap-2.5">
                  <OpportunitySignalLogo size={26} variant="color" />
                  <span className="font-display text-lg font-bold text-[#172033]">
                    {activeBrand.name}
                  </span>
                </div>
                <div className="hidden sm:flex items-center gap-6 text-xs font-medium text-[#64748B]">
                  <span className="text-[#172033] font-semibold">Opportunity Radar</span>
                  <span>Opportunity Collections</span>
                  <span>Program Watch</span>
                  <span>Opportunity Passport</span>
                </div>
                <span className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#4338CA] rounded-lg">
                  Get Personalized Alerts
                </span>
              </div>
              <div className="p-8 sm:p-10 space-y-4 max-w-3xl">
                <div className="text-xs font-semibold text-[#4338CA]">{activeTagline}</div>
                <h3 className="font-display text-3xl sm:text-4xl font-bold text-[#172033] tracking-tight">
                  Discover opportunities before they pass you by.
                </h3>
                <p className="text-sm text-[#64748B] leading-relaxed">
                  Jobs, internships, scholarships, hackathons and student programs from across the
                  internet, organized around your eligibility and delivered while there&rsquo;s
                  still time to act.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onNavigateToRadar}
                    className="px-4 py-2.5 text-xs font-semibold text-white bg-[#4338CA] hover:bg-[#3730A3] rounded-lg"
                  >
                    Explore opportunities
                  </button>
                  <button
                    type="button"
                    onClick={onNavigateToRadar}
                    className="px-4 py-2.5 text-xs font-semibold text-[#0F766E] bg-teal-50 border border-teal-200 rounded-lg"
                  >
                    Get personalized alerts
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {contextPreviewTab === 'icon' && (
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="text-xs text-[#64748B] font-medium">
              Context 2: &ldquo;The Opportunity Signal&rdquo; — 6 Required Logo Variants (Section 7.3)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* 1. Primary Horizontal Logo */}
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="text-[11px] font-semibold text-[#64748B]">
                  01. Primary Horizontal Logo
                </div>
                <div className="flex items-center gap-3 py-2">
                  <OpportunitySignalLogo size={34} variant="color" />
                  <span className="font-display text-xl font-bold text-[#172033] tracking-tight">
                    {activeBrand.name}
                  </span>
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Two open arcs forming a continuous loop + forward signal point
                </div>
              </div>

              {/* 2. Compact Icon-Only Logo */}
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="text-[11px] font-semibold text-[#64748B]">
                  02. Compact Icon-Only (Mobile App Launcher)
                </div>
                <div className="flex items-center gap-4 py-1">
                  <div className="w-14 h-14 rounded-2xl bg-[#FAFAFC] border border-[#E2E8F0] flex items-center justify-center shadow-xs">
                    <OpportunitySignalLogo size={34} variant="color" />
                  </div>
                  <div className="w-14 h-14 rounded-2xl bg-[#4338CA] flex items-center justify-center shadow-xs">
                    <OpportunitySignalLogo size={34} variant="mono-light" />
                  </div>
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Recognizable without wordmark on Android/iOS home screens
                </div>
              </div>

              {/* 3. Monochrome Logo */}
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="text-[11px] font-semibold text-[#64748B]">
                  03. Monochrome Logo (Print &amp; Official Docs)
                </div>
                <div className="flex items-center gap-3 py-2">
                  <OpportunitySignalLogo size={34} variant="mono-dark" />
                  <span className="font-display text-xl font-bold text-[#172033] tracking-tight">
                    {activeBrand.name}
                  </span>
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Single-ink Deep Slate (#172033) without gradient dependency
                </div>
              </div>

              {/* 4. Light-Background Version */}
              <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="text-[11px] font-semibold text-[#64748B]">
                  04. Light-Background Surface (#FAFAFC)
                </div>
                <div className="flex items-center gap-3 py-2">
                  <OpportunitySignalLogo size={34} variant="color" />
                  <div>
                    <div className="font-display text-lg font-bold text-[#172033]">
                      {activeBrand.name}
                    </div>
                    <div className="text-[11px] text-[#0F766E] font-medium">
                      {activeTagline}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Default light-first application canvas lockup
                </div>
              </div>

              {/* 5. Dark-Background Version */}
              <div className="bg-[#172033] border border-slate-800 rounded-lg p-5 flex flex-col justify-between gap-4 text-white">
                <div className="text-[11px] font-semibold text-slate-400">
                  05. Dark-Background Surface (#172033)
                </div>
                <div className="flex items-center gap-3 py-2">
                  <OpportunitySignalLogo size={34} variant="mono-light" />
                  <span className="font-display text-xl font-bold text-white tracking-tight">
                    {activeBrand.name}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  High-contrast inverted presentation for dark surfaces
                </div>
              </div>

              {/* 6. Small-Size Favicon Version */}
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col justify-between gap-4">
                <div className="text-[11px] font-semibold text-[#64748B]">
                  06. Small-Size Browser Tab Favicon (16px &amp; 24px)
                </div>
                <div className="flex items-center gap-4 py-2">
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-slate-100 border border-[#E2E8F0] rounded-t-lg text-xs text-[#172033]">
                    <OpportunitySignalLogo size={16} variant="color" />
                    <span className="truncate max-w-[140px] font-medium">
                      {activeBrand.name} — {activeTagline}
                    </span>
                  </div>
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Open loop geometry remains legible at 16×16px tab scale
                </div>
              </div>
            </div>
          </div>
        )}

        {contextPreviewTab === 'email' && (
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="text-xs text-[#64748B] font-medium">
              Context 3: Email Newsletter Digest (&ldquo;Mauka Alerts&rdquo;)
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 max-w-2xl space-y-4 text-xs">
              <div className="border-b border-[#E2E8F0] pb-3 flex items-center justify-between">
                <div>
                  <div className="text-[#64748B]">
                    From:{' '}
                    <strong className="text-[#172033]">
                      {activeBrand.name} Alerts &lt;alerts@{activeBrand.domainCandidates[0]}&gt;
                    </strong>
                  </div>
                  <div className="font-display text-sm font-bold text-[#172033] mt-1">
                    3 new opportunities match your 2027 B.Tech profile (1 closing in 3 days)
                  </div>
                </div>
                <OpportunitySignalLogo size={24} variant="color" />
              </div>
              <p className="text-[#172033]">
                Get relevant opportunities delivered to you. Spend less time searching and more time
                preparing.
              </p>
              <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-4 space-y-2">
                <div className="font-semibold text-[#4338CA]">
                  Razorpay — Product Engineering Winter Internship (2027 Batch)
                </div>
                <div className="text-[#172033]">
                  <strong>Why you matched:</strong> This internship matches your degree (B.Tech) and
                  graduation year (2027). Applications close in 11 days.
                </div>
                <div className="text-[#64748B] font-mono tabular-nums">
                  Source: Razorpay Careers Portal · Last checked: 1 Nov 2026
                </div>
              </div>
            </div>
          </div>
        )}

        {contextPreviewTab === 'notification' && (
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="text-xs text-[#64748B] font-medium">
              Context 4: Transparent Opportunity Notification Cards (Section 10.4)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-2">
                <div className="flex items-center justify-between text-[#64748B]">
                  <span className="font-semibold text-[#172033]">{activeBrand.name}</span>
                  <span className="font-mono tabular-nums">Just now</span>
                </div>
                <p className="text-[#172033] font-medium">
                  &ldquo;New opportunity: A student developer program matches your interests.&rdquo;
                </p>
                <div className="text-[#0F766E]">
                  GitHub Campus Experts (India Cohort) · Eligible based on your profile
                </div>
              </div>

              <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-2">
                <div className="flex items-center justify-between text-[#64748B]">
                  <span className="font-semibold text-[#172033]">{activeBrand.name}</span>
                  <span className="font-mono tabular-nums">2h ago</span>
                </div>
                <p className="text-[#172033] font-medium">
                  &ldquo;Deadline update: The organizer has extended the application window.&rdquo;
                </p>
                <div className="text-[#F59E0B] font-medium">
                  Official source re-verified · Saved in your Application Tracker
                </div>
              </div>

              <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-2">
                <div className="flex items-center justify-between text-[#64748B]">
                  <span className="font-semibold text-[#172033]">{activeBrand.name}</span>
                  <span className="font-mono tabular-nums">Program Watch</span>
                </div>
                <p className="text-[#172033] font-medium">
                  &ldquo;Applications may open soon: This program has a recurring history, but a new
                  date has not been confirmed.&rdquo;
                </p>
                <div className="text-[#64748B]">
                  Google Summer of Code (GSoC) · Preparation window active
                </div>
              </div>
            </div>
          </div>
        )}

        {contextPreviewTab === 'community' && (
          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="text-xs text-[#64748B] font-medium">
              Context 5: Word-of-Mouth College Community Recommendation (Section 2.1 &amp; 13.2)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-2">
                <div className="text-[#64748B] font-medium">
                  Verbal &amp; Peer Group Chat Share Test
                </div>
                <p className="text-sm font-medium text-[#172033] leading-relaxed">
                  &ldquo;Have you checked <strong>{activeBrand.name}</strong>? It sends alerts about
                  internships, ISRO research fellowships, and scholarships before the application
                  window closes.&rdquo;
                </p>
                <div className="text-[#0F766E] pt-1">
                  ✓ Natural pronunciation · ✓ Clear category breadth beyond just jobs
                </div>
              </div>

              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-2">
                <div className="text-[#64748B] font-medium">Short Brand Story (Section 13.2)</div>
                <p className="text-sm font-bold text-[#172033]">
                  Great opportunities shouldn&rsquo;t depend on being in the right group chat.
                </p>
                <p className="text-[#64748B] leading-relaxed">
                  We&rsquo;re building a better way to discover internships, jobs, scholarships,
                  competitions and student programs. Because finding out late shouldn&rsquo;t be the
                  reason an opportunity is lost.
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SECTION 4: TAGLINE STRATEGY, VOICE & TONE, AND BRAND ARCHITECTURE (Sections 5, 6, 8, 15) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left 6 Cols: Tagline Selector & Brand Architecture */}
        <div className="lg:col-span-6 space-y-8">
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="border-b border-[#E2E8F0] pb-3">
              <p className="text-xs font-semibold text-[#4338CA]">Section 5 · Tagline Strategy</p>
              <h3 className="font-display text-lg font-bold text-[#172033]">
                03. Primary &amp; Alternative Taglines
              </h3>
            </div>
            <div className="divide-y divide-[#E2E8F0] text-xs">
              {ALTERNATIVE_TAGLINES.map((item) => {
                const isSelected = activeTagline === item.tagline;
                return (
                  <div
                    key={item.tagline}
                    className="py-2.5 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="font-semibold text-[#172033]">{item.tagline}</div>
                      <div className="text-[#64748B]">{item.direction}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectTagline(item.tagline)}
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 ${
                        isSelected
                          ? 'bg-[#4338CA] text-white'
                          : 'bg-slate-100 text-[#172033] hover:bg-slate-200'
                      }`}
                    >
                      {isSelected ? 'Active' : 'Use Tagline'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="border-b border-[#E2E8F0] pb-3">
              <p className="text-xs font-semibold text-[#0F766E]">
                Section 15 · Master Brand &amp; Sub-Module Architecture
              </p>
              <h3 className="font-display text-lg font-bold text-[#172033]">
                04. Brand Architecture System
              </h3>
            </div>
            <div className="divide-y divide-[#E2E8F0] text-xs">
              {BRAND_ARCHITECTURE_MODULES.map((mod) => (
                <div
                  key={mod.component}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                >
                  <div>
                    <span className="text-[#64748B]">{mod.component}:</span>{' '}
                    <strong className="font-display font-bold text-[#172033]">
                      {mod.component === 'Main platform' ? activeBrand.name : mod.name}
                    </strong>
                  </div>
                  <div className="text-[#64748B]">{mod.purpose}</div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right 6 Cols: Voice & Tone Matrix + Color System + Phase 3 Audience Survey */}
        <div className="lg:col-span-6 space-y-8">
          <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="border-b border-[#E2E8F0] pb-3">
              <p className="text-xs font-semibold text-[#4338CA]">
                Section 6.4 · Voice &amp; Tone Rules
              </p>
              <h3 className="font-display text-lg font-bold text-[#172033]">
                05. Brand Voice: Transparent vs. Hype
              </h3>
            </div>
            <div className="space-y-3 text-xs">
              {BRAND_VOICE_COMPARISONS.map((v, i) => (
                <div
                  key={i}
                  className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-3.5 space-y-1.5"
                >
                  <div className="font-semibold text-[#172033]">
                    {v.context} · <span className="text-[#64748B] font-normal">{v.principle}</span>
                  </div>
                  <div className="text-[#B91C1C] line-through">Instead of: &ldquo;{v.insteadOf}&rdquo;</div>
                  <div className="text-[#15803D] font-medium">
                    Use: &ldquo;{v.use}&rdquo;
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="border-b border-[#E2E8F0] pb-3">
              <p className="text-xs font-semibold text-[#0F766E]">
                Section 8 · Light-First High-Clarity Color System
              </p>
              <h3 className="font-display text-lg font-bold text-[#172033]">
                06. Official Brand Color Tokens
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              {BRAND_COLOR_SYSTEM.map((col) => (
                <div
                  key={col.role}
                  className="border border-[#E2E8F0] rounded-lg p-2.5 flex items-center gap-2.5"
                >
                  <div
                    className="w-7 h-7 rounded-md border border-slate-300 shrink-0"
                    style={{ backgroundColor: col.hex }}
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-[#172033] truncate">{col.name}</div>
                    <div className="font-mono tabular-nums text-[11px] text-[#64748B]">
                      {col.hex}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="border-b border-[#E2E8F0] pb-3 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-[#4338CA]">
                  Section 16 Phase 3 · Target Audience Testing (15–25 Students)
                </p>
                <h3 className="font-display text-lg font-bold text-[#172033]">
                  07. Student Recall &amp; Trust Poll
                </h3>
              </div>
            </div>
            <ul className="space-y-1 text-xs text-[#64748B]">
              {AUDIENCE_VALIDATION_QUESTIONS.slice(0, 4).map((q, idx) => (
                <li key={idx}>
                  <span className="font-mono tabular-nums text-[#172033]">Q{idx + 1}.</span> {q}
                </li>
              ))}
            </ul>
            <div className="pt-2 border-t border-[#E2E8F0] flex flex-wrap gap-2">
              {BRAND_CANDIDATES.slice(0, 4).map((c) => {
                const voted = votedIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleCastValidationVote(c.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                      voted
                        ? 'bg-[#15803D] text-white border-[#15803D]'
                        : 'bg-[#FAFAFC] text-[#172033] border-[#E2E8F0] hover:border-[#4338CA]'
                    }`}
                  >
                    {voted && <Check className="w-3.5 h-3.5" />}
                    <span>{c.name}</span>
                    <span className="font-mono tabular-nums opacity-80">
                      ({validationVotes[c.id]})
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
