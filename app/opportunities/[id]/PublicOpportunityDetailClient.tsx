'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import {
  OpportunityRecord,
} from '@/lib/opportunities-data';
import { PublicOrganizationProfileView } from '@/lib/organizations/organization-engine';
import type { CanonicalDeadlineIntelligence } from '@/lib/tracker/deadline-notification-engine';
import {
  ShieldCheck,
  Calendar,
  MapPin,
  Building2,
  ExternalLink,
  ArrowLeft,
  Sparkles,
  Share2,
  Briefcase,
  CheckCircle2,
  ChevronRight,
  Columns3,
} from 'lucide-react';
import { Button } from '@/components/ui/design-system';
import { ThemeToggle } from '@/components/ThemeToggle';
import ExperienceState from '@/components/ExperienceState';

interface PublicOpportunityDetailClientProps {
  opportunity: OpportunityRecord;
  deadlineIntelligence: CanonicalDeadlineIntelligence;
  relatedOpportunities: OpportunityRecord[];
  organizationProfile: PublicOrganizationProfileView | null;
}

export function PublicOpportunityDetailClient({
  opportunity,
  deadlineIntelligence,
  relatedOpportunities,
  organizationProfile,
}: PublicOpportunityDetailClientProps) {
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setCopiedLink(false);
    }
  };

  const dl = deadlineIntelligence;
  const applyLabel =
    dl.isApplicationsOpen && !dl.hasUncertainty
      ? 'Apply on official portal'
      : 'Check official source';
  const sourceLabel =
    opportunity.verificationStatus === 'officially_verified'
      ? 'Officially verified'
      : opportunity.verificationStatus === 'verified_third_party'
        ? 'Third-party verified'
        : 'Check source details';

  return (
    <div className="min-h-screen bg-[var(--eiq-canvas)] text-[var(--eiq-ink)] flex flex-col">
      {/* Top Navigation Bar */}
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      <header className="eiq-glass-nav sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 min-h-[56px] sm:min-h-16 py-1.5 sm:py-2 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link href="/" className="shrink-0 min-h-[44px] inline-flex items-center">
              <BrandLogo size="sm" showWordmark={true} />
            </Link>
            <span className="hidden sm:inline text-[var(--eiq-border-strong)]" aria-hidden="true">|</span>
            <Link
              href="/?tab=discover"
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[44px] px-2 text-xs sm:text-sm font-semibold text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Discover</span>
            </Link>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <ThemeToggle />
            <Link
              href={`/opportunity-comparison?compare=${encodeURIComponent(opportunity.id)}`}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] text-xs font-semibold text-[var(--eiq-ink)] hover:border-[var(--eiq-primary)] hover:text-[var(--eiq-primary)] transition-colors"
            >
              <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Compare</span>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyLink}
              className="hidden md:inline-flex text-xs items-center gap-1.5 min-h-[40px]"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{copiedLink ? 'Link Copied!' : 'Share'}</span>
            </Button>
            <a
              href={opportunity.applicationUrl || opportunity.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 min-h-[44px] rounded-full bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs sm:text-sm font-semibold shadow-[var(--eiq-shadow-sm)] transition-all whitespace-nowrap"
            >
              <span className="sm:hidden">{dl.isApplicationsOpen && !dl.hasUncertainty ? 'Apply' : 'Official URL'}</span>
              <span className="hidden sm:inline">{applyLabel}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main
        id="main-content"
        tabIndex={-1}
        className="student-journey eiq-public-detail flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-10 pb-[max(2rem,env(safe-area-inset-bottom))] focus:outline-none"
      >
        {/* Mobile Back / Compare / Share action strip (keeps sticky header compact on phones) */}
        <div className="md:hidden flex flex-wrap items-center justify-between gap-2 mb-5">
          <Link
            href="/?tab=discover"
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] text-xs font-semibold text-[var(--eiq-ink)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Discover</span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href={`/opportunity-comparison?compare=${encodeURIComponent(opportunity.id)}`}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] text-xs font-semibold text-[var(--eiq-ink)]"
            >
              <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Compare</span>
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyLink}
              className="!min-h-[44px] !px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{copiedLink ? 'Copied' : 'Share'}</span>
            </Button>
          </div>
        </div>
        {!dl.isApplicationsOpen && !dl.hasUncertainty ? (
          <div className="mb-6">
            <ExperienceState
              kind="expired"
              variant="inline"
              headingLevel="h2"
              compact={true}
              title="Applications may have closed for this cycle"
              description="The recorded deadline for this opportunity has passed. Verify whether a new cohort or extension opened on the official portal, or explore active opportunities."
              actionHref="/?tab=discover"
              actionLabel="Browse active opportunities"
            />
          </div>
        ) : null}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main 2-column description and eligibility */}
          <div className="lg:col-span-2 space-y-6">
            {/* Header Card */}
            <div className="student-page-heading eiq-detail-heading space-y-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border border-[var(--eiq-border)]">
                  {opportunity.category}
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[var(--eiq-soft-alt)] text-[var(--eiq-blue)] border border-[var(--eiq-border)]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{sourceLabel}</span>
                </span>
                {dl.state === 'closing_soon' && (
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] border border-[var(--color-warning-border)]">
                    Closing Soon ({dl.daysRemaining}d left)
                  </span>
                )}
                {dl.state === 'rolling' && (
                  <span className="px-3 py-1 rounded-full text-xs font-semibold bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border border-[var(--eiq-border)]">
                    Rolling Applications
                  </span>
                )}
              </div>

              <h1 className="font-display text-2xl sm:text-4xl font-bold text-[var(--eiq-ink)] tracking-tight leading-tight">
                {opportunity.title}
              </h1>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm sm:text-base text-[var(--eiq-muted)]">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[var(--eiq-blue)] shrink-0" />
                  {organizationProfile ? (
                    <Link
                      href={`/organizations/${organizationProfile.slug}`}
                      className="font-medium text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] underline underline-offset-4 decoration-[var(--eiq-border-strong)]"
                    >
                      {opportunity.organization}
                    </Link>
                  ) : (
                    <span className="font-medium text-[var(--eiq-ink)]">
                      {opportunity.organization}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[var(--eiq-coral)] shrink-0" />
                  <span>
                    {opportunity.location} ({opportunity.workMode})
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" />
                  <span>Deadline: {dl.istDisplayLabel}</span>
                </div>
              </div>
            </div>

            <section className="eiq-detail-facts" aria-label="Opportunity at a glance">
              <div>
                <Calendar aria-hidden="true" size={22} />
                <small>Deadline</small>
                <strong>{dl.istDisplayLabel}</strong>
              </div>
              <div>
                <Briefcase aria-hidden="true" size={22} />
                <small>Compensation</small>
                <strong>{opportunity.compensation || 'Not specified'}</strong>
              </div>
              <div>
                <MapPin aria-hidden="true" size={22} />
                <small>Work mode</small>
                <strong>{opportunity.workMode || 'Not specified'}</strong>
              </div>
            </section>

            {/* Overview & Summary */}
            <div className="rounded-3xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 sm:p-8 space-y-5 shadow-[var(--eiq-shadow-sm)]">
              <h2 className="font-display text-xl font-bold text-[var(--eiq-ink)] flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-[var(--eiq-blue)]" />
                <span>Overview</span>
              </h2>
              <p className="text-base text-[var(--eiq-muted)] leading-relaxed">
                {opportunity.summary}
              </p>

              {opportunity.compensation && (
                <div className="p-4 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-[var(--eiq-muted)] font-semibold uppercase tracking-wider">
                      Compensation
                    </div>
                    <div className="text-base font-bold text-[var(--eiq-primary)] mt-0.5">
                      {opportunity.compensation}
                    </div>
                  </div>
                  <span className="text-xs font-mono text-[var(--eiq-muted)]">
                    {opportunity.compensationType}
                  </span>
                </div>
              )}
            </div>

            {/* Eligibility Requirements */}
            <div className="rounded-3xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 sm:p-8 space-y-5 shadow-[var(--eiq-shadow-sm)]">
              <h2 className="font-display text-xl font-bold text-[var(--eiq-ink)] flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[var(--eiq-primary)]" />
                <span>Eligibility requirements</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] space-y-1">
                  <div className="text-xs text-[var(--eiq-muted)] font-medium">
                    Who can apply
                  </div>
                  <div className="text-sm font-semibold text-[var(--eiq-ink)]">
                    {opportunity.eligibleStages.join(', ') || 'Not specified in listing'}
                  </div>
                </div>

                <div className="p-4 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] space-y-1">
                  <div className="text-xs text-[var(--eiq-muted)] font-medium">
                    Degrees
                  </div>
                  <div className="text-sm font-semibold text-[var(--eiq-ink)]">
                    {opportunity.eligibleDegrees?.join(', ') || 'Not specified in listing'}
                  </div>
                </div>

                {opportunity.eligibleBatches && opportunity.eligibleBatches.length > 0 && (
                  <div className="p-4 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] space-y-1">
                    <div className="text-xs text-[var(--eiq-muted)] font-medium">
                      Graduation years
                    </div>
                    <div className="text-sm font-semibold text-[var(--eiq-ink)]">
                      Class of {opportunity.eligibleBatches.join(', ')}
                    </div>
                  </div>
                )}

                {opportunity.requiredExam && opportunity.requiredExam !== 'None' && (
                  <div className="p-4 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] space-y-1">
                    <div className="text-xs text-[var(--eiq-muted)] font-medium">
                      Required exam
                    </div>
                    <div className="text-sm font-semibold text-[var(--color-warning-text)]">
                      {opportunity.requiredExam}
                    </div>
                  </div>
                )}
              </div>

              {opportunity.requiredSkills && opportunity.requiredSkills.length > 0 && (
                <div className="space-y-2.5 pt-2">
                  <div className="text-xs font-semibold text-[var(--eiq-muted)] uppercase tracking-wider">
                    Skills &amp; preparation keywords
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {opportunity.requiredSkills.map((sk) => (
                      <span
                        key={sk}
                        className="px-3 py-1 rounded-lg text-xs font-medium bg-[var(--eiq-soft-alt)] text-[var(--eiq-ink)] border border-[var(--eiq-border)]"
                      >
                        {sk}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Interactive Passport Banner */}
            <div className="p-5 sm:p-6 rounded-3xl border border-[var(--eiq-primary)]/30 bg-[var(--eiq-soft)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-base font-bold text-[var(--eiq-ink)] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--eiq-primary)]" />
                  <span>Check your eligibility</span>
                </div>
                <p className="text-sm text-[var(--eiq-muted)]">
                  Compare this opportunity against your degree, branch, batch, and skills.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  window.location.href = '/?tab=passport';
                }}
                className="w-full sm:w-auto !min-h-[44px] whitespace-nowrap shrink-0"
              >
                <span>Complete your Passport</span>
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </div>

          {/* Right Sidebar: Trust, Actions, and Related Opportunities */}
          <div className="space-y-6 eiq-detail-sidebar">
            {/* Quick Actions Card */}
            <div className="rounded-3xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 sm:p-6 space-y-4 shadow-[var(--eiq-shadow-sm)]">
              <h3 className="text-sm font-bold text-[var(--eiq-ink)] uppercase tracking-wider">
                Official Application
              </h3>
              <p className="text-sm text-[var(--eiq-muted)] leading-relaxed">
                Apply directly with the organization on their verified portal.
              </p>
              <a
                href={opportunity.applicationUrl || opportunity.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-sm font-semibold transition-all shadow-[var(--eiq-shadow-glow)]"
              >
                <span>{applyLabel}</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <Link
                href={`/opportunity-comparison?compare=${encodeURIComponent(opportunity.id)}`}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] hover:border-[var(--eiq-primary)] text-[var(--eiq-ink)] text-sm font-semibold transition-colors"
              >
                <Columns3 className="w-4 h-4 text-[var(--eiq-primary)]" aria-hidden="true" />
                <span>Compare with others</span>
              </Link>

              <Link
                href={`/?tab=discover&opp=${encodeURIComponent(opportunity.id)}`}
                className="w-full min-h-[44px] inline-flex items-center justify-center rounded-full border border-[var(--eiq-border)] text-[var(--eiq-ink)] text-sm font-semibold hover:border-[var(--eiq-primary)]"
              >Record application outcome</Link>

              <div className="pt-4 border-t border-[var(--eiq-border)] space-y-2.5 text-xs text-[var(--eiq-muted)]">
                <div className="flex items-center justify-between gap-2">
                  <span>Source Verification</span>
                  <span className="text-[var(--eiq-primary)] font-semibold">{sourceLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Source Portal</span>
                  <span className="text-[var(--eiq-ink)] font-medium truncate max-w-[160px]">
                    {opportunity.sourceName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Last Verified</span>
                  <span className="font-mono text-[var(--eiq-ink)]">
                    {opportunity.lastChecked || 'Not specified'}
                  </span>
                </div>
              </div>
            </div>

            {/* Related Opportunities */}
            {relatedOpportunities.length > 0 && (
              <div className="rounded-3xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-6 space-y-4 shadow-[var(--eiq-shadow-sm)]">
                <h3 className="text-sm font-bold text-[var(--eiq-ink)] uppercase tracking-wider">
                  Related Opportunities
                </h3>
                <div className="space-y-3">
                  {relatedOpportunities.map((rel) => (
                    <Link
                      key={rel.id}
                      href={`/opportunities/${rel.slug || rel.id}`}
                      className="block p-3.5 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] hover:border-[var(--eiq-primary)]/50 transition-all group"
                    >
                      <div className="text-xs font-semibold text-[var(--eiq-primary)]">
                        {rel.organization}
                      </div>
                      <div className="text-sm font-bold text-[var(--eiq-ink)] line-clamp-2 mt-0.5 group-hover:text-[var(--eiq-primary)] transition-colors">
                        {rel.title}
                      </div>
                      <div className="text-xs text-[var(--eiq-muted)] mt-1.5 flex items-center justify-between">
                        <span>{rel.category}</span>
                        <span className="font-mono">{rel.deadline}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
      <PublicSiteFooter />
    </div>
  );
}
