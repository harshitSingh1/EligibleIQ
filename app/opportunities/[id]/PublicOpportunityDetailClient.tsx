'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import {
  OpportunityRecord,
  DEFAULT_STUDENT_PROFILE,
  TrackedApplication,
} from '@/lib/opportunities-data';
import { PublicOrganizationProfileView } from '@/lib/organizations/organization-engine';
import OpportunityDetailDrawer from '@/components/OpportunityDetailDrawer';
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
  const [isDetailDrawerOpen, setIsDetailDrawerOpen] = useState(false);

  const handleCopyLink = () => {
    if (typeof window !== 'undefined') {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const dl = deadlineIntelligence;

  return (
    <div className="min-h-screen bg-[#0A0E1A] text-[#F8FAFC]">
      {/* Top Navigation Bar */}
      <header className="eiq-glass-nav sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/" className="shrink-0">
              <BrandLogo size="sm" showWordmark={true} />
            </Link>
            <span className="text-[#334155]">|</span>
            <Link
              href="/?tab=discover"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#94A3B8] hover:text-[#F8FAFC] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Discover</span>
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyLink}
              className="border-[#334155] text-xs inline-flex items-center gap-1.5"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{copiedLink ? 'Link Copied!' : 'Share'}</span>
            </Button>
            <a
              href={opportunity.applicationUrl || opportunity.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold shadow-sm transition-all"
            >
              <span>Apply on Official Portal</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main 2-column description and eligibility */}
          <div className="lg:col-span-2 space-y-6">
            {/* Header Card */}
            <div className="rounded-2xl border border-[#1E293B] bg-[#111827] p-6 sm:p-8 space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#2563EB]/20 text-[#60A5FA] border border-[#2563EB]/40">
                  {opportunity.category}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#10B981]/20 text-[#34D399] border border-[#10B981]/40">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Officially Verified Source</span>
                </span>
                {dl.state === 'closing_soon' && (
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#F59E0B]/20 text-[#FBBF24] border border-[#F59E0B]/40">
                    Closing Soon ({dl.daysRemaining}d left)
                  </span>
                )}
                {dl.state === 'rolling' && (
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#8B5CF6]/20 text-[#C4B5FD] border border-[#8B5CF6]/40">
                    Rolling Applications
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-snug">
                {opportunity.title}
              </h1>

              <div className="flex flex-wrap items-center gap-4 text-sm text-[#94A3B8]">
                <div className="flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#60A5FA]" />
                  {organizationProfile ? (
                    <Link
                      href={`/organizations/${organizationProfile.slug}`}
                      className="hover:text-white underline underline-offset-4 decoration-[#334155]"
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
                  <span>Deadline: {dl.deadlineDisplayDate}</span>
                </div>
              </div>
            </div>

            {/* Overview & Summary */}
            <div className="rounded-2xl border border-[#1E293B] bg-[#111827] p-6 sm:p-8 space-y-4">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-[#38BDF8]" />
                <span>Opportunity Overview</span>
              </h2>
              <p className="text-sm sm:text-base text-[#CBD5E1] leading-relaxed">
                {opportunity.summary}
              </p>

              {opportunity.compensation && (
                <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] flex items-center justify-between">
                  <div>
                    <div className="text-xs text-[#94A3B8] font-medium uppercase tracking-wider">
                      Verified Compensation
                    </div>
                    <div className="text-base font-bold text-[#34D399] mt-0.5">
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
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[#34D399]" />
                <span>Verified Eligibility Criteria</span>
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] space-y-1">
                  <div className="text-xs text-[#94A3B8] font-medium">Eligible Academic Cohorts</div>
                  <div className="text-sm font-semibold text-white">
                    {opportunity.eligibleStages.join(', ')}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] space-y-1">
                  <div className="text-xs text-[#94A3B8] font-medium">Accepted Degrees</div>
                  <div className="text-sm font-semibold text-white">
                    {opportunity.eligibleDegrees?.join(', ') || 'Open to all disciplines'}
                  </div>
                </div>

                {opportunity.eligibleBatches && opportunity.eligibleBatches.length > 0 && (
                  <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] space-y-1">
                    <div className="text-xs text-[#94A3B8] font-medium">Graduation Batches</div>
                    <div className="text-sm font-semibold text-white">
                      Class of {opportunity.eligibleBatches.join(', ')}
                    </div>
                  </div>
                )}

                {opportunity.requiredExam && opportunity.requiredExam !== 'None' && (
                  <div className="p-4 rounded-xl border border-[#1E293B] bg-[#0F172A] space-y-1">
                    <div className="text-xs text-[#94A3B8] font-medium">Required Examination</div>
                    <div className="text-sm font-semibold text-[#FBBF24]">
                      {opportunity.requiredExam}
                    </div>
                  </div>
                )}
              </div>

              {opportunity.requiredSkills && opportunity.requiredSkills.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">
                    Required Skills & Focus Areas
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
            <div className="p-5 rounded-xl border border-[#2563EB]/40 bg-[#1E3A8A]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-bold text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#60A5FA]" />
                  <span>Check Your Eligibility & Prepare Application</span>
                </div>
                <p className="text-xs text-[#94A3B8]">
                  Open EligibleIQ’s in-depth eligibility evaluator, document checklist, and reminder manager.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setIsDetailDrawerOpen(true)}
                className="whitespace-nowrap"
              >
                <span>Open Full Analysis</span>
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </div>

          {/* Right Sidebar: Trust, Actions, and Related Opportunities */}
          <div className="space-y-6">
            {/* Quick Actions Card */}
            <div className="rounded-2xl border border-[#1E293B] bg-[#111827] p-6 space-y-4">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Official Application
              </h3>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                EligibleIQ never charges application fees or intercepts submissions. Applications are completed directly on the official host portal.
              </p>
              <a
                href={opportunity.applicationUrl || opportunity.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-all shadow-md shadow-[#2563EB]/20"
              >
                <span>Go to Official Website</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <div className="pt-3 border-t border-[#1E293B] space-y-2 text-xs text-[#94A3B8]">
                <div className="flex items-center justify-between">
                  <span>Source Verification</span>
                  <span className="text-[#34D399] font-medium">Verified</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Source Portal</span>
                  <span className="text-[#E2E8F0] font-medium truncate max-w-[150px]">
                    {opportunity.sourceName}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Last Verified</span>
                  <span className="text-[#E2E8F0]">{opportunity.lastChecked || 'Recent'}</span>
                </div>
              </div>
            </div>

            {/* Related Opportunities */}
            {relatedOpportunities.length > 0 && (
              <div className="rounded-2xl border border-[#1E293B] bg-[#111827] p-6 space-y-4">
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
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
                      <div className="text-sm font-bold text-white line-clamp-2 mt-0.5">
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

      {/* Interactive OpportunityDetailDrawer */}
      {isDetailDrawerOpen && (
        <OpportunityDetailDrawer
          opportunityId={opportunity.id}
          opportunities={[opportunity, ...relatedOpportunities]}
          profile={DEFAULT_STUDENT_PROFILE}
          applications={[]}
          onClose={() => setIsDetailDrawerOpen(false)}
          onEditPassport={() => {
            if (typeof window !== 'undefined') {
              window.location.href = '/?tab=passport';
            }
          }}
          getAppStage={() => undefined}
          onUpdateStage={() => {
            if (typeof window !== 'undefined') {
              window.location.href = '/?tab=discover';
            }
          }}
          onOpenSubmitModal={() => {}}
          onReportIssue={() => {}}
        />
      )}
    </div>
  );
}
