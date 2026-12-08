'use client';

import React from 'react';
import {
  ArrowRight,
  Compass,
  Clock,
  ShieldCheck,
  Briefcase,
  Award,
  FlaskConical,
  Code2,
  Landmark,
  UserCheck,
  CheckCircle2,
  Bookmark,
  Calendar,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import {
  OpportunityRecord,
  StudentProfile,
  ApplicationStage,
  evaluateEligibility,
  getDeadlineMetrics,
} from '@/lib/opportunities-data';
import { CATEGORY_PILLARS } from '@/lib/discovery/category-config';
import { CategoryPillarId } from '@/lib/discovery/discovery-types';
import {
  Button,
  OpportunityCard,
  EligibilityIndicator,
  DeadlineIndicator,
  getCategoryVisualMeta,
} from '@/components/ui/design-system';

export function selectCuratedHomepageOpportunities(
  opportunities: OpportunityRecord[],
  limit = 4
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
    metrics: getDeadlineMetrics(opp.deadline),
  }));

  const activeFirst = withDeadlineEval.sort((a, b) => {
    const aExpired = a.metrics.isExpired ? 1 : 0;
    const bExpired = b.metrics.isExpired ? 1 : 0;
    if (aExpired !== bExpired) return aExpired - bExpired;

    const aDays = a.metrics.daysRemaining ?? 999;
    const bDays = b.metrics.daysRemaining ?? 999;
    return aDays - bDays;
  });

  return activeFirst.slice(0, limit).map((item) => item.opp);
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

const PILLAR_ICONS: Record<
  Exclude<CategoryPillarId, 'all'>,
  {
    icon: React.ComponentType<{ className?: string }>;
    accentClass: string;
    badgeClass: string;
    glowClass: string;
  }
> = {
  career_experience: {
    icon: Briefcase,
    accentClass: 'text-[#A78BFA]',
    badgeClass: 'bg-[#8B5CF6]/15 border-[#8B5CF6]/35 text-[#C4B5FD]',
    glowClass:
      'hover:border-[#8B5CF6]/60 hover:shadow-[0_12px_32px_rgba(139,92,246,0.16)]',
  },
  financial_aid: {
    icon: Award,
    accentClass: 'text-[#34D399]',
    badgeClass: 'bg-[#34D399]/15 border-[#34D399]/35 text-[#34D399]',
    glowClass:
      'hover:border-[#34D399]/60 hover:shadow-[0_12px_32px_rgba(52,211,153,0.14)]',
  },
  academic_research: {
    icon: FlaskConical,
    accentClass: 'text-[#22D3EE]',
    badgeClass: 'bg-[#22D3EE]/15 border-[#22D3EE]/35 text-[#22D3EE]',
    glowClass:
      'hover:border-[#22D3EE]/60 hover:shadow-[0_12px_32px_rgba(34,211,238,0.15)]',
  },
  competitions_challenges: {
    icon: Code2,
    accentClass: 'text-[#FBBF24]',
    badgeClass: 'bg-[#FBBF24]/15 border-[#FBBF24]/35 text-[#FBBF24]',
    glowClass:
      'hover:border-[#FBBF24]/60 hover:shadow-[0_12px_32px_rgba(251,191,36,0.14)]',
  },
  government_exams: {
    icon: Landmark,
    accentClass: 'text-[#60A5FA]',
    badgeClass: 'bg-[#60A5FA]/15 border-[#60A5FA]/35 text-[#93C5FD]',
    glowClass:
      'hover:border-[#60A5FA]/60 hover:shadow-[0_12px_32px_rgba(96,165,250,0.15)]',
  },
};

export interface EligibleIQHomepageProps {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  getAppStage: (oppId: string) => ApplicationStage | undefined;
  onUpdateStage: (oppId: string, stage: ApplicationStage | 'Remove') => void;
  onInspectOpportunity: (oppId: string) => void;
  onExploreOpportunities: () => void;
  onSelectPillar: (pillar: Exclude<CategoryPillarId, 'all'>) => void;
  onOpenPassport: () => void;
  onOpenTracker: () => void;
  onOpenCollections: () => void;
  onOpenDashboard?: () => void;
}

export type MaukaLoopHomepageProps = EligibleIQHomepageProps;

export function EligibleIQHomepage({
  opportunities,
  profile,
  getAppStage,
  onUpdateStage,
  onInspectOpportunity,
  onExploreOpportunities,
  onSelectPillar,
  onOpenPassport,
  onOpenTracker,
  onOpenDashboard,
}: EligibleIQHomepageProps) {
  const curatedOpportunities = React.useMemo(
    () => selectCuratedHomepageOpportunities(opportunities, 4),
    [opportunities]
  );

  const pillarCounts = React.useMemo(
    () => derivePillarOpportunityCounts(opportunities),
    [opportunities]
  );

  const heroSpotlightOpps = React.useMemo(
    () => curatedOpportunities.slice(0, 3),
    [curatedOpportunities]
  );

  const scrollToHowItWorks = () => {
    if (typeof document !== 'undefined') {
      const el = document.getElementById('how-eligibleiq-works');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  return (
    <div className="space-y-20 pb-12">
      {/* =====================================================================
          3.1 HERO SECTION
         ===================================================================== */}
      <section className="relative overflow-hidden rounded-3xl border border-[#293650] bg-[#121A2F] ml-hero-glow">
        <div className="absolute inset-0 ml-grid-pattern opacity-35 pointer-events-none" />
        <div className="relative z-10 px-6 py-12 sm:px-10 sm:py-16 lg:px-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Hero Copy & CTAs */}
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#18233B] border border-[#8B5CF6]/40 text-[#C4B5FD] text-xs font-semibold uppercase tracking-[0.14em]">
                <Sparkles
                  className="w-3.5 h-3.5 text-[#22D3EE]"
                  aria-hidden="true"
                />
                <span>YOUR NEXT OPPORTUNITY STARTS HERE</span>
              </div>

              <h1 className="font-display font-bold text-[#F8FAFC] text-4xl sm:text-5xl lg:text-[3.5rem] leading-[1.06] tracking-[-0.03em]">
                Your next big opportunity{' '}
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#A78BFA] via-[#C4B5FD] to-[#22D3EE]">
                  won&apos;t wait.
                </span>
              </h1>

              <p className="text-base sm:text-lg text-[#A7B4CC] leading-relaxed max-w-2xl">
                Discover internships, scholarships, fellowships, research
                opportunities, hackathons and career launches tailored to your
                background, goals and timeline.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Button
                  variant="primary"
                  size="lg"
                  onClick={onExploreOpportunities}
                  iconRight={<ArrowRight className="w-4 h-4" />}
                >
                  Explore opportunities
                </Button>
                {onOpenDashboard && (
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={onOpenDashboard}
                  >
                    Open Student Dashboard
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={scrollToHowItWorks}
                >
                  How EligibleIQ works
                </Button>
              </div>

              {/* Active Passport Context Chip */}
              <div className="pt-3 flex flex-wrap items-center gap-3 text-xs text-[#A7B4CC]">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1020]/80 border border-[#293650] text-[#F8FAFC] font-medium">
                  <UserCheck
                    className="w-3.5 h-3.5 text-[#22D3EE]"
                    aria-hidden="true"
                  />
                  Matching for: {profile.degree} ({profile.branch}) · Class of{' '}
                  {profile.graduationYear}
                </span>
                <button
                  type="button"
                  onClick={onOpenPassport}
                  className="text-[#22D3EE] hover:text-[#67E8F9] font-medium underline underline-offset-4 transition-colors cursor-pointer"
                >
                  Customize Opportunity Passport
                </button>
              </div>
            </div>

            {/* Layered Interactive Hero Composition */}
            <div className="lg:col-span-5">
              <div className="relative mx-auto max-w-md lg:max-w-none">
                <div
                  className="absolute -inset-3 rounded-3xl bg-gradient-to-tr from-[#8B5CF6]/20 via-[#22D3EE]/10 to-transparent blur-2xl pointer-events-none"
                  aria-hidden="true"
                />

                <div className="relative rounded-2xl border border-[#293650] bg-[#0B1020]/90 p-5 shadow-2xl space-y-4 backdrop-blur-md">
                  <div className="flex items-center justify-between pb-3 border-b border-[#293650]">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#34D399]" />
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#F8FAFC]">
                        Live Opportunity Feed
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#22D3EE] bg-[#22D3EE]/10 border border-[#22D3EE]/30 px-2 py-0.5 rounded-md">
                      Eligibility-First
                    </span>
                  </div>

                  <div className="space-y-3">
                    {heroSpotlightOpps.map((opp, idx) => {
                      const elig = evaluateEligibility(opp, profile);
                      const catMeta = getCategoryVisualMeta(opp.category);
                      const CatIcon = catMeta.icon;
                      const safeOppId = opp.id || opp.slug || `hero-opp-${idx}`;
                      return (
                        <div
                          key={`hero-spotlight-${safeOppId}-${idx}`}
                          onClick={() => onInspectOpportunity(opp.id)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onInspectOpportunity(opp.id);
                            }
                          }}
                          className="group rounded-xl border border-[#293650] bg-[#121A2F] hover:bg-[#18233B] hover:border-[#8B5CF6]/50 p-3.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE]"
                        >
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold border ${catMeta.badgeClass}`}
                              >
                                <CatIcon className="w-3 h-3 shrink-0" />
                                <span className="truncate">{opp.category}</span>
                              </span>
                              <span className="text-xs text-[#A7B4CC] truncate">
                                {opp.organization}
                              </span>
                            </div>
                            <EligibilityIndicator status={elig.status} />
                          </div>

                          <div className="font-display font-bold text-sm text-[#F8FAFC] group-hover:text-[#C4B5FD] transition-colors line-clamp-1 mb-2">
                            {opp.title}
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs">
                            <DeadlineIndicator deadline={opp.deadline} />
                            <span className="text-[#22D3EE] font-medium inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                              Inspect <ArrowRight className="w-3 h-3" />
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex items-center justify-between text-xs text-[#A7B4CC]">
                    <span>Evaluated against your degree, batch &amp; skills</span>
                    <button
                      type="button"
                      onClick={onExploreOpportunities}
                      className="text-[#C4B5FD] hover:text-[#F8FAFC] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      Open Discover <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          3.2 CURATED OPPORTUNITY PREVIEW SECTION
         ===================================================================== */}
      <section aria-labelledby="curated-preview-heading" className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#22D3EE]">
              CURATED FOR YOUR TIMELINE
            </span>
            <h2
              id="curated-preview-heading"
              className="font-display font-bold text-2xl sm:text-3xl text-[#F8FAFC] mt-1 tracking-tight"
            >
              Featured opportunities open right now
            </h2>
            <p className="text-sm text-[#A7B4CC] mt-1">
              Real, source-verified listings evaluated against your Opportunity
              Passport.
            </p>
          </div>
          <Button
            variant="secondary"
            size="md"
            onClick={onExploreOpportunities}
            iconRight={<ArrowRight className="w-4 h-4" />}
          >
            Explore all opportunities
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {curatedOpportunities.map((opp, idx) => {
            const elig = evaluateEligibility(opp, profile);
            const safeOppId = opp.id || opp.slug || `curated-opp-${idx}`;
            return (
              <OpportunityCard
                key={`curated-card-${safeOppId}-${idx}`}
                opportunity={opp}
                eligibility={elig}
                savedStage={getAppStage(opp.id)}
                onSaveToggle={(id, stage) => onUpdateStage(id, stage)}
                onInspect={(id) => onInspectOpportunity(id)}
              />
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          3.3 PRODUCT VALUE SECTION
         ===================================================================== */}
      <section aria-labelledby="product-value-heading" className="space-y-8">
        <div className="max-w-2xl">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A78BFA]">
            BUILT FOR CLARITY
          </span>
          <h2
            id="product-value-heading"
            className="font-display font-bold text-2xl sm:text-3xl text-[#F8FAFC] mt-1 tracking-tight"
          >
            Why students rely on EligibleIQ
          </h2>
          <p className="text-sm sm:text-base text-[#A7B4CC] mt-2">
            Designed so you never miss a life-changing deadline or waste hours
            decoding scattered eligibility rules.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="eiq-bento-card rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4 hover:border-[#8B5CF6]/50 transition-all">
            <div className="w-11 h-11 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/35 flex items-center justify-center text-[#C4B5FD]">
              <Compass className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="font-display font-bold text-xl text-[#F8FAFC]">
              Find your fit
            </h3>
            <p className="text-sm text-[#A7B4CC] leading-relaxed">
              See opportunities that align with your degree, graduation year,
              skills and goals.
            </p>
          </div>

          <div className="eiq-bento-card rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4 hover:border-[#22D3EE]/50 transition-all">
            <div className="w-11 h-11 rounded-xl bg-[#22D3EE]/15 border border-[#22D3EE]/35 flex items-center justify-center text-[#22D3EE]">
              <Clock className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="font-display font-bold text-xl text-[#F8FAFC]">
              Stay ahead of deadlines
            </h3>
            <p className="text-sm text-[#A7B4CC] leading-relaxed">
              Track upcoming deadlines and save opportunities before applications
              close.
            </p>
          </div>

          <div className="eiq-bento-card rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4 hover:border-[#34D399]/50 transition-all">
            <div className="w-11 h-11 rounded-xl bg-[#34D399]/15 border border-[#34D399]/35 flex items-center justify-center text-[#34D399]">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="font-display font-bold text-xl text-[#F8FAFC]">
              Know the source
            </h3>
            <p className="text-sm text-[#A7B4CC] leading-relaxed">
              Access official application links and clear opportunity details in
              one place.
            </p>
          </div>
        </div>
      </section>

      {/* =====================================================================
          3.4 CATEGORY DISCOVERY GRID
         ===================================================================== */}
      <section
        aria-labelledby="category-discovery-heading"
        className="space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#22D3EE]">
              EXPLORE BY PATHWAY
            </span>
            <h2
              id="category-discovery-heading"
              className="font-display font-bold text-2xl sm:text-3xl text-[#F8FAFC] mt-1 tracking-tight"
            >
              Browse across 5 opportunity pillars
            </h2>
            <p className="text-sm text-[#A7B4CC] mt-1">
              Select a pillar to launch the Opportunity Radar pre-filtered to
              that track.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {CATEGORY_PILLARS.filter(
            (pillar): pillar is typeof pillar & { id: Exclude<CategoryPillarId, 'all'> } =>
              pillar.id !== 'all'
          ).map((pillar) => {
            const meta = PILLAR_ICONS[pillar.id];
            const IconComponent = meta.icon;
            const count = pillarCounts[pillar.id] ?? 0;

            return (
              <button
                key={`pillar-card-${pillar.id}`}
                type="button"
                onClick={() => onSelectPillar(pillar.id)}
                className={`group text-left eiq-bento-card rounded-2xl border border-[#293650] bg-[#121A2F] hover:bg-[#18233B] p-5 transition-all flex flex-col justify-between gap-5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] ${meta.glowClass}`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center ${meta.badgeClass}`}
                    >
                      <IconComponent className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-md bg-[#0B1020] border border-[#293650] text-[#F8FAFC]">
                      {count} {count === 1 ? 'listing' : 'listings'}
                    </span>
                  </div>

                  <h3 className="font-display font-bold text-base text-[#F8FAFC] group-hover:text-[#C4B5FD] transition-colors">
                    {pillar.shortTitle}
                  </h3>

                  <p className="text-xs text-[#A7B4CC] leading-relaxed">
                    {pillar.description}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#293650]/70 flex items-center justify-between text-xs font-semibold text-[#22D3EE]">
                  <span>Explore track</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          3.5 PERSONAL OPPORTUNITY WORKFLOW SECTION
         ===================================================================== */}
      <section
        id="how-eligibleiq-works"
        aria-labelledby="workflow-heading"
        className="rounded-3xl border border-[#293650] bg-[#121A2F] p-6 sm:p-10 lg:p-12 space-y-8"
      >
        <div className="max-w-2xl">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A78BFA]">
            HOW ELIGIBLEIQ WORKS
          </span>
          <h2
            id="workflow-heading"
            className="font-display font-bold text-2xl sm:text-3xl text-[#F8FAFC] mt-1 tracking-tight"
          >
            Your personal opportunity workflow
          </h2>
          <p className="text-sm sm:text-base text-[#A7B4CC] mt-2">
            Four connected steps take you from discovering an opening to
            submitting a verified application on time.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="rounded-2xl border border-[#293650] bg-[#0B1020]/80 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-[#A78BFA] bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 px-2.5 py-1 rounded-md">
                  STEP 01
                </span>
                <UserCheck
                  className="w-5 h-5 text-[#A78BFA]"
                  aria-hidden="true"
                />
              </div>
              <h3 className="font-display font-bold text-lg text-[#F8FAFC]">
                Opportunity Passport
              </h3>
              <p className="text-xs text-[#A7B4CC] leading-relaxed">
                Set your degree, branch, graduation year, skills, and qualified
                exams once.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenPassport}
              className="text-xs font-semibold text-[#C4B5FD] hover:text-[#F8FAFC] inline-flex items-center gap-1 pt-2 cursor-pointer"
            >
              Configure Passport <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-2xl border border-[#293650] bg-[#0B1020]/80 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-[#34D399] bg-[#34D399]/15 border border-[#34D399]/30 px-2.5 py-1 rounded-md">
                  STEP 02
                </span>
                <CheckCircle2
                  className="w-5 h-5 text-[#34D399]"
                  aria-hidden="true"
                />
              </div>
              <h3 className="font-display font-bold text-lg text-[#F8FAFC]">
                Eligibility Matching
              </h3>
              <p className="text-xs text-[#A7B4CC] leading-relaxed">
                Every listing is checked against your profile so you immediately
                see what fits and what requires verification.
              </p>
            </div>
            <button
              type="button"
              onClick={onExploreOpportunities}
              className="text-xs font-semibold text-[#34D399] hover:text-[#F8FAFC] inline-flex items-center gap-1 pt-2 cursor-pointer"
            >
              See Matched Listings <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-2xl border border-[#293650] bg-[#0B1020]/80 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-[#22D3EE] bg-[#22D3EE]/15 border border-[#22D3EE]/30 px-2.5 py-1 rounded-md">
                  STEP 03
                </span>
                <Bookmark
                  className="w-5 h-5 text-[#22D3EE]"
                  aria-hidden="true"
                />
              </div>
              <h3 className="font-display font-bold text-lg text-[#F8FAFC]">
                Application Tracker
              </h3>
              <p className="text-xs text-[#A7B4CC] leading-relaxed">
                Save promising openings, check off required documents, and move
                applications from Preparing to Applied.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenTracker}
              className="text-xs font-semibold text-[#22D3EE] hover:text-[#F8FAFC] inline-flex items-center gap-1 pt-2 cursor-pointer"
            >
              Open Tracker <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-2xl border border-[#293650] bg-[#0B1020]/80 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-[#FBBF24] bg-[#FBBF24]/15 border border-[#FBBF24]/30 px-2.5 py-1 rounded-md">
                  STEP 04
                </span>
                <Calendar
                  className="w-5 h-5 text-[#FBBF24]"
                  aria-hidden="true"
                />
              </div>
              <h3 className="font-display font-bold text-lg text-[#F8FAFC]">
                Program Calendar
              </h3>
              <p className="text-xs text-[#A7B4CC] leading-relaxed">
                Plan ahead for recurring flagship cycles like GSoC, Smart India
                Hackathon, Mitacs, and annual scholarships.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenTracker}
              className="text-xs font-semibold text-[#FBBF24] hover:text-[#F8FAFC] inline-flex items-center gap-1 pt-2 cursor-pointer"
            >
              View Cycle Windows <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* =====================================================================
          3.6 FINAL CALL-TO-ACTION SECTION
         ===================================================================== */}
      <section className="relative overflow-hidden rounded-3xl border border-[#8B5CF6]/40 bg-gradient-to-br from-[#18233B] via-[#121A2F] to-[#0B1020] p-8 sm:p-12 lg:p-16 text-center">
        <div className="max-w-2xl mx-auto space-y-5">
          <h2 className="font-display font-bold text-3xl sm:text-4xl text-[#F8FAFC] tracking-tight">
            There&apos;s more out there than you think.
          </h2>
          <p className="text-base sm:text-lg text-[#A7B4CC]">
            Start exploring opportunities that fit your next step.
          </p>
          <div className="pt-2 flex justify-center">
            <Button
              variant="primary"
              size="lg"
              onClick={onExploreOpportunities}
              iconRight={<ArrowRight className="w-4 h-4" />}
            >
              Find your next opportunity
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

export const MaukaLoopHomepage = EligibleIQHomepage;
export default EligibleIQHomepage;
