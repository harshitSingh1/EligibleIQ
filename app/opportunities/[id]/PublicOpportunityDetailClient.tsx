'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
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
  Clock,
  Briefcase,
  CheckCircle2,
  ChevronRight,
  Info,
} from 'lucide-react';
import { Button } from '@/components/ui/design-system';
import { ThemeToggle } from '@/components/ThemeToggle';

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
  const applyLabel = dl.isApplicationsOpen && !dl.hasUncertainty ? 'Apply on official portal' : 'Check official source';
  const sourceLabel = opportunity.verificationStatus === 'officially_verified' ? 'Officially verified' : opportunity.verificationStatus === 'verified_third_party' ? 'Third-party verified' : 'Check source details';

  return (
    <div className="min-h-screen bg-[#fffcf8] dark:bg-[#100d20] text-[#17132d] dark:text-[#f9f6ff]">
      {/* Top Navigation Bar */}
      <header className="eiq-glass-nav sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/" className="shrink-0">
              <BrandLogo size="sm" showWordmark={true} />
            </Link>
            <span className="text-[#CBD5E1] dark:text-[#403653]">|</span>
            <Link
              href="/?tab=discover"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#625c76] dark:text-[#bdb3cf] hover:text-[#17132d] dark:hover:text-[#f9f6ff] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Discover</span>
            </Link>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <ThemeToggle />
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyLink}
              className="border-[#e9e2f5] dark:border-[#403653] text-xs inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{copiedLink ? 'Link Copied!' : 'Share'}</span>
            </Button>
            <a
              href={opportunity.applicationUrl || opportunity.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#5835dc] hover:bg-[#4827c4] text-white text-xs font-semibold shadow-sm transition-all"
            >
              <span>{applyLabel}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="student-journey eiq-public-detail max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main 2-column description and eligibility */}
          <div className="lg:col-span-2 space-y-6">
            {/* Header Card */}
            <div className="student-page-heading eiq-detail-heading space-y-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#5835dc]/12 dark:bg-[#8B5CF6]/20 text-[#5835dc] dark:text-[#C4B5FD] border border-[#5835dc]/25 dark:border-[#8B5CF6]/40">
                  {opportunity.category}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#0284C7]/12 dark:bg-[#22D3EE]/15 text-[#0284C7] dark:text-[#22D3EE] border border-[#0284C7]/25 dark:border-[#22D3EE]/35">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{opportunity.verificationStatus === 'officially_verified' ? 'Officially verified' : opportunity.verificationStatus === 'verified_third_party' ? 'Third-party verified' : 'Check source details'}</span>
                </span>
                {dl.state === 'closing_soon' && (
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#F59E0B]/15 text-[#B45309] dark:text-[#FBBF24] border border-[#F59E0B]/35">
                    Closing Soon ({dl.daysRemaining}d left)
                  </span>
                )}
                {dl.state === 'rolling' && (
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#8B5CF6]/15 text-[#5835dc] dark:text-[#C4B5FD] border border-[#8B5CF6]/35">
                    Rolling Applications
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#F8FAFC] tracking-tight leading-snug">
                {opportunity.title}
              </h1>

              <div className="flex flex-wrap items-center gap-4 text-base text-[#94A3B8]">
                <div className="flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#60A5FA]" />
                  {organizationProfile ? (
                    <Link
                      href={`/organizations/${organizationProfile.slug}`}
                      className="hover:text-[#F8FAFC] underline underline-offset-4 decoration-[#334155]"
                    >
                      {opportunity.organization}
                    </Link>
                  ) : (
                    <span>{opportunity.organization}</span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#F43F5E]" />
                  <span>
                    {opportunity.location} ({opportunity.workMode})
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#F59E0B]" />
                  <span>Deadline: {dl.istDisplayLabel}</span>
                </div>
              </div>
            </div>

            <section className="eiq-detail-facts" aria-label="Opportunity at a glance">
              <div><Calendar aria-hidden="true" size={22}/><small>Deadline</small><strong>{dl.istDisplayLabel}</strong></div>
              <div><Briefcase aria-hidden="true" size={22}/><small>Compensation</small><strong>{opportunity.compensation || 'Not specified'}</strong></div>
              <div><MapPin aria-hidden="true" size={22}/><small>Work mode</small><strong>{opportunity.workMode || 'Not specified'}</strong></div>
            </section>

            {/* Overview & Summary */}
            <div className="rounded-2xl border border-[#1E293B] bg-[#111827] p-6 sm:p-8 space-y-4">
              <h2 className="text-lg font-bold text-[#F8FAFC] flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-[#38BDF8]" />
                <span>Overview</span>
              </h2>
              <p className="text-sm sm:text-base text-[#CBD5E1] leading-relaxed">
                {opportunity.summary}
              </p>

              {opportunity.compensation && (
                <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] flex items-center justify-between">
                  <div>
                    <div className="text-xs text-[#94A3B8] font-medium uppercase tracking-wider">
                      Compensation
                    </div>
                    <div className="text-base font-bold text-[#C4B5FD] mt-0.5">
                      {opportunity.compensation}
                    </div>
                  </div>
                  <span className="text-xs text-[#64748B]">
                    {opportunity.compensationType}
                  </span>
                </div>
              )}
            </div>

            {/* Eligibility Requirements */}
            <div className="rounded-2xl border border-[#1E293B] bg-[#111827] p-6 sm:p-8 space-y-5">
              <h2 className="text-lg font-bold text-[#F8FAFC] flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[#22D3EE]" />
                <span>Eligibility requirements</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] space-y-1">
                  <div className="text-xs text-[#94A3B8] font-medium">Who can apply</div>
                  <div className="text-sm font-semibold text-[#F8FAFC]">
                    {opportunity.eligibleStages.join(', ') || 'Not specified in listing'}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] space-y-1">
                  <div className="text-xs text-[#94A3B8] font-medium">Degrees</div>
                  <div className="text-sm font-semibold text-[#F8FAFC]">
                    {opportunity.eligibleDegrees?.join(', ') || 'Not specified in listing'}
                  </div>
                </div>

                {opportunity.eligibleBatches && opportunity.eligibleBatches.length > 0 && (
                  <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] space-y-1">
                    <div className="text-xs text-[#94A3B8] font-medium">Graduation years</div>
                    <div className="text-sm font-semibold text-[#F8FAFC]">
                      Class of {opportunity.eligibleBatches.join(', ')}
                    </div>
                  </div>
                )}

                {opportunity.requiredExam && opportunity.requiredExam !== 'None' && (
                  <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] space-y-1">
                    <div className="text-xs text-[#94A3B8] font-medium">Required exam</div>
                    <div className="text-sm font-semibold text-[#FBBF24]">
                      {opportunity.requiredExam}
                    </div>
                  </div>
                )}
              </div>

              {opportunity.requiredSkills && opportunity.requiredSkills.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">
                    Skills
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {opportunity.requiredSkills.map((sk) => (
                      <span
                        key={sk}
                        className="px-2.5 py-1 rounded-md text-xs font-medium bg-[#1E293B] text-[#E2E8F0] border border-[#334155]"
                      >
                        {sk}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Interactive Detail Drawer Button for Full Analysis */}
            <div className="p-5 rounded-xl border border-[#5835dc]/35 dark:border-[#8B5CF6]/40 bg-[#f5f0ff] dark:bg-[#27203e] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-bold text-[#17132d] dark:text-[#F8FAFC] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#5835dc] dark:text-[#C4B5FD]" />
                  <span>Check your eligibility</span>
                </div>
                <p className="text-xs text-[#625c76] dark:text-[#bdb3cf]">
                  Check this opportunity against your qualifications.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => { window.location.href = '/?tab=passport'; }}
                className="whitespace-nowrap"
              >
                <span>Complete your Passport</span>
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </div>

          {/* Right Sidebar: Trust, Actions, and Related Opportunities */}
          <div className="space-y-6 eiq-detail-sidebar">
            {/* Quick Actions Card */}
            <div className="rounded-2xl border border-[#1E293B] bg-[#111827] p-6 space-y-4">
              <h3 className="text-sm font-bold text-[#F8FAFC] uppercase tracking-wider">
                Official Application
              </h3>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Apply directly with the organization.
              </p>
              <a
                href={opportunity.applicationUrl || opportunity.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#5835dc] hover:bg-[#4827c4] text-white text-sm font-semibold transition-all shadow-md shadow-[#5835dc]/20"
              >
                <span>{applyLabel}</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <div className="pt-3 border-t border-[#1E293B] space-y-2 text-xs text-[#94A3B8]">
                <div className="flex items-center justify-between">
                  <span>Source Verification</span>
                  <span className="text-[#22D3EE] font-medium">{sourceLabel}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Source Portal</span>
                  <span className="text-[#E2E8F0] font-medium truncate max-w-[150px]">
                    {opportunity.sourceName}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Last Verified</span>
                  <span className="text-[#E2E8F0]">{opportunity.lastChecked || 'Not specified'}</span>
                </div>
              </div>
            </div>

            {/* Related Opportunities */}
            {relatedOpportunities.length > 0 && (
              <div className="rounded-2xl border border-[#1E293B] bg-[#111827] p-6 space-y-4">
                <h3 className="text-sm font-bold text-[#F8FAFC] uppercase tracking-wider">
                  Related Opportunities
                </h3>
                <div className="space-y-3">
                  {relatedOpportunities.map((rel) => (
                    <Link
                      key={rel.id}
                      href={`/opportunities/${rel.slug || rel.id}`}
                      className="block p-3 rounded-xl border border-[#1E293B] bg-[#0F172A] hover:border-[#334155] transition-all group"
                    >
                      <div className="text-xs font-semibold text-[#60A5FA] group-hover:text-[#93C5FD]">
                        {rel.organization}
                      </div>
                      <div className="text-sm font-bold text-[#F8FAFC] line-clamp-2 mt-0.5">
                        {rel.title}
                      </div>
                      <div className="text-xs text-[#64748B] mt-1 flex items-center justify-between">
                        <span>{rel.category}</span>
                        <span>{rel.deadline}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

    </div>
  );
}
