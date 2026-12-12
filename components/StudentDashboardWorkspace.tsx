'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  ArrowRight,
  Bookmark,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  MapPin,
  ShieldCheck,
  UserCheck,
  Wallet,
  AlertCircle,
  Bell,
  ChevronDown,
  Layers,
  Sparkles,
} from 'lucide-react';
const StudentPlanUpgradeModal = dynamic(
  () => import('./StudentPlanUpgradeModal').then((mod) => mod.StudentPlanUpgradeModal),
  { ssr: false }
);
import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  ApplicationStage,
  APPLICATION_STAGES,
} from '@/lib/opportunities-data';
import {
  PassportSectionId,
  calculatePassportCompleteness,
} from '@/lib/passport/passport-engine';
import {
  selectClosingSoonOpportunities,
  selectPersonalizedRecommendations,
  selectNewlyDiscoveredOpportunities,
  selectPriorityActions,
  selectUpcomingTimelineItems,
  selectTrackerSummary,
  getCanonicalPublishedOpportunities,
} from '@/lib/dashboard/dashboard-selectors';
import {
  Button,
  EligibilityIndicator,
  DeadlineIndicator,
  EmptyStateCard,
  getCategoryVisualMeta,
} from '@/components/ui/design-system';
import type { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import { buildDeadlineAttentionSummary } from '@/lib/tracker/deadline-notification-engine';

export interface StudentDashboardWorkspaceProps {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  reminders?: PersonalReminder[];
  isAuthenticated: boolean;
  onInspectOpportunity: (oppId: string) => void;
  onUpdateStage: (oppId: string, stage: ApplicationStage | 'Remove') => void;
  onOpenRadar: (options?: { onlySaved?: boolean; sortBy?: string }) => void;
  onOpenPassport: (section?: PassportSectionId) => void;
  onOpenTracker: (
    subTab?: 'saved' | 'applications' | 'reminders' | 'calendar'
  ) => void;
  onOpenCollections: () => void;
}

export function StudentDashboardWorkspace({
  opportunities,
  profile,
  applications,
  reminders = [],
  isAuthenticated,
  onInspectOpportunity,
  onUpdateStage,
  onOpenRadar,
  onOpenPassport,
  onOpenTracker,
  onOpenCollections,
}: StudentDashboardWorkspaceProps) {
  // 1. Canonical Published Opportunities
  const publishedOpportunities = useMemo(
    () => getCanonicalPublishedOpportunities(opportunities),
    [opportunities]
  );

  // 2. Passport Completeness & Greeting
  const completeness = useMemo(
    () => calculatePassportCompleteness(profile),
    [profile]
  );

  const studentFirstName = useMemo(() => {
    const raw = (profile.displayName || '').trim();
    if (!raw || raw.toLowerCase() === 'guest' || raw.toLowerCase() === 'student') {
      return null;
    }
    return raw.split(/\s+/)[0];
  }, [profile.displayName]);

  // 3. Shared Dashboard Selectors
  const priorityActions = useMemo(
    () =>
      selectPriorityActions({
        opportunities: publishedOpportunities,
        profile,
        applications,
        maxActions: 4,
      }),
    [publishedOpportunities, profile, applications]
  );

  const closingSoonItems = useMemo(
    () =>
      selectClosingSoonOpportunities({
        opportunities: publishedOpportunities,
        profile,
        applications,
        maxDaysWindow: 30,
        limit: 4,
      }),
    [publishedOpportunities, profile, applications]
  );

  const recommendationsResult = useMemo(
    () =>
      selectPersonalizedRecommendations({
        opportunities: publishedOpportunities,
        profile,
        applications,
        limit: 4,
      }),
    [publishedOpportunities, profile, applications]
  );

  const newlyDiscoveredResult = useMemo(
    () =>
      selectNewlyDiscoveredOpportunities({
        opportunities: publishedOpportunities,
        profile,
        applications,
        limit: 4,
      }),
    [publishedOpportunities, profile, applications]
  );

  const upcomingTimelineItems = useMemo(
    () =>
      selectUpcomingTimelineItems({
        opportunities: publishedOpportunities,
        profile,
        applications,
        reminders,
        limit: 6,
      }),
    [publishedOpportunities, profile, applications, reminders]
  );

  const trackerSummary = useMemo(
    () => selectTrackerSummary(applications),
    [applications]
  );

  const deadlineAttentionSummary = useMemo(
    () =>
      buildDeadlineAttentionSummary({
        opportunities: publishedOpportunities,
        applications,
        personalReminders: reminders,
      }),
    [publishedOpportunities, applications, reminders]
  );

  const isBrandNewUser =
    !profile.onboardingCompleted &&
    applications.length === 0 &&
    (!profile.degree || !profile.degree.trim());

  const [showPotentialMismatches, setShowPotentialMismatches] = useState(false);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);

  return (
    <div
      className="eiq-dashboard student-journey space-y-7 pb-8"
      data-testid="student-dashboard-workspace"
    >
      {/* =====================================================================
          A. PERSONALIZED WELCOME AREA & PASSPORT INDICATOR
         ===================================================================== */}
      <section
        aria-labelledby="dashboard-welcome-heading"
        className="student-page-heading eiq-dashboard-welcome"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#A7B4CC]">
              <span className="font-semibold text-[#22D3EE]">
                Student Dashboard
              </span>
              <span aria-hidden="true">·</span>
              <span>Never find out too late.</span>
              <button
                type="button"
                onClick={() => setIsUpgradeModalOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-violet-500/10 text-[var(--sj-accent)] border border-violet-500/30 hover:bg-violet-500/20 transition ml-1 cursor-pointer"
              >
                <Sparkles className="w-3 h-3 text-[var(--sj-accent)]" />
                <span>Scholar Pro &amp; Plans</span>
              </button>
              {!isAuthenticated && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Local browser session</span>
                </>
              )}
            </div>

            <h1
              id="dashboard-welcome-heading"
              className="font-display font-bold text-2xl sm:text-3xl text-[#F8FAFC] tracking-tight"
              style={{ textWrap: 'balance' }}
            >
              {studentFirstName
                ? `Welcome back, ${studentFirstName}.`
                : 'Your next opportunity starts here.'}
            </h1>

            <p className="text-sm text-[#A7B4CC] leading-relaxed">
              Find your matches, see what closes next, and choose your next step.
            </p>
          </div>

          {/* Compact Eligibility Passport Status Card */}
          <div className="rounded-xl border border-[#293650] bg-[#0B1020]/90 p-4 sm:p-5 lg:min-w-[360px] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <UserCheck
                  className="w-4 h-4 text-[#22D3EE] shrink-0"
                  aria-hidden="true"
                />
                <span className="font-display font-bold text-sm text-[#F8FAFC]">
                  Eligibility Passport
                </span>
              </div>
              <span className="font-mono text-xs font-bold text-[#22D3EE] tabular-nums">
                {completeness.overallPercentage}% complete
              </span>
            </div>

            <div
              className="w-full h-1.5 rounded-full bg-[#18233B] overflow-hidden"
              role="progressbar"
              aria-valuenow={completeness.overallPercentage}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Eligibility Passport completeness"
            >
              <div
                className="h-full bg-[#8B5CF6] transition-all duration-200"
                style={{ width: `${completeness.overallPercentage}%` }}
              />
            </div>

            {profile.degree && profile.graduationYear ? (
              <p className="text-xs text-[#A7B4CC]">
                {profile.degree}
                {profile.branch ? ` · ${profile.branch}` : ''} · Class of{' '}
                {profile.graduationYear} · {profile.skills.length} skill(s)
              </p>
            ) : (
              <p className="text-xs text-[#A7B4CC]">
                Personalization is limited until your profile is complete.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenPassport()}
                className="text-xs font-semibold text-[#C4B5FD] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
              >
                <span>
                  {completeness.overallPercentage < 100
                    ? 'Complete or edit Passport'
                    : 'View or edit Passport'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <Button
                variant="primary"
                size="sm"
                onClick={() => onOpenRadar()}
                iconRight={<ArrowRight className="w-3.5 h-3.5" />}
              >
                Discover
              </Button>
            </div>
          </div>
        </div>

        {/* New User / Incomplete Profile Banner */}
        {(isBrandNewUser ||
          recommendationsResult.personalizationStatusMessage) && (
          <div className="mt-5 pt-4 border-t border-[#293650] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-start sm:items-center gap-2 text-[#A7B4CC]">
              <AlertCircle
                className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5 sm:mt-0"
                aria-hidden="true"
              />
              <span>
                {recommendationsResult.personalizationStatusMessage ||
                  'Personalization is limited until your profile is complete. You can still browse all published opportunities anytime.'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenPassport('education')}
              >
                Complete Passport
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* =====================================================================
          B. ONE USEFUL NEXT ACTION (PRIORITIZED TOP ACTION + COLLAPSED SECONDARY STEPS)
         ===================================================================== */}
      {priorityActions.length === 0 && (
        <section className="eiq-dashboard-focus eiq-dashboard-start" aria-labelledby="dashboard-start-heading">
          <div><span className="eiq-focus-kicker">Your next move</span>
          <h2 id="dashboard-start-heading">{isBrandNewUser ? 'Build your career Passport.' : 'Explore something new.'}</h2>
          <p>{isBrandNewUser ? 'Add your degree and skills to discover relevant paths.' : 'No priority action was identified from your current data.'}</p></div>
          <Button variant="primary" onClick={() => isBrandNewUser ? onOpenPassport('education') : onOpenRadar()} iconRight={<ArrowRight size={18}/>}>{isBrandNewUser ? 'Get started' : 'Explore opportunities'}</Button>
        </section>
      )}
      {priorityActions.length > 0 && (
        <section
          aria-labelledby="dashboard-priority-heading"
          className="space-y-3"
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2
                id="dashboard-priority-heading"
                className="font-display font-bold text-lg sm:text-xl text-[#F8FAFC]"
              >
                Your next move
              </h2>
              <p className="text-xs text-[#A7B4CC]">
                Focus on what matters next.
              </p>
            </div>
          </div>

          {(() => {
            const topAction = priorityActions[0];
            const isHighUrgency = topAction.urgency === 'high';
            const secondaryActions = priorityActions.slice(1);
            return (
              <div className="space-y-2.5">
                <div className="eiq-dashboard-focus rounded-2xl border border-[#8B5CF6]/45 bg-[#121A2F] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          isHighUrgency ? 'text-[#FBBF24]' : 'text-[#22D3EE]'
                        }`}
                      >
                        {isHighUrgency ? 'Time-sensitive action' : 'Next step'}
                      </span>
                      <span aria-hidden="true" className="text-[#64748B]">·</span>
                      <span className="text-[#C4B5FD] sj-serif-accent italic text-sm">
                        Priority focus
                      </span>
                    </div>
                    <h3 className="font-display font-bold text-base sm:text-lg text-[#F8FAFC]">
                      {topAction.title}
                    </h3>
                    <p className="text-xs text-[#A7B4CC] leading-relaxed max-w-2xl">
                      {topAction.description}
                    </p>
                  </div>

                  <div className="shrink-0">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        if (topAction.targetOpportunityId) {
                          onInspectOpportunity(topAction.targetOpportunityId);
                        } else if (topAction.targetPassportSection) {
                          onOpenPassport(topAction.targetPassportSection);
                        } else if (topAction.targetNavTab === 'tracker') {
                          onOpenTracker('applications');
                        } else if (topAction.targetNavTab === 'passport') {
                          onOpenPassport();
                        } else {
                          onOpenRadar();
                        }
                      }}
                      iconRight={<ArrowRight className="w-3.5 h-3.5" />}
                    >
                      {topAction.ctaLabel}
                    </Button>
                  </div>
                </div>

                {secondaryActions.length > 0 && (
                  <details className="group rounded-xl border border-[#293650] bg-[#121A2F]/70 overflow-hidden">
                    <summary className="px-4 py-2.5 text-xs font-semibold text-[#A7B4CC] hover:text-[#F8FAFC] flex items-center justify-between cursor-pointer list-none">
                      <span>
                        View {secondaryActions.length} more{' '}
                        {secondaryActions.length === 1 ? 'action' : 'actions'}
                      </span>
                      <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="p-4 pt-2 border-t border-[#293650]/70 grid grid-cols-1 md:grid-cols-3 gap-3">
                      {secondaryActions.map((action) => (
                        <div
                          key={action.id}
                          className="rounded-xl border border-[#293650] bg-[#0B1020] p-3.5 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <h4 className="font-display font-bold text-xs text-[#F8FAFC]">
                              {action.title}
                            </h4>
                            <p className="text-[11px] text-[#A7B4CC] leading-relaxed">
                              {action.description}
                            </p>
                          </div>
                          <div className="flex justify-end">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                if (action.targetOpportunityId) {
                                  onInspectOpportunity(action.targetOpportunityId);
                                } else if (action.targetPassportSection) {
                                  onOpenPassport(action.targetPassportSection);
                                } else if (action.targetNavTab === 'tracker') {
                                  onOpenTracker('applications');
                                } else if (action.targetNavTab === 'passport') {
                                  onOpenPassport();
                                } else {
                                  onOpenRadar();
                                }
                              }}
                            >
                              {action.ctaLabel}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {/* =====================================================================
          H. QUICK ACTIONS BAR (COMPACT, PURPOSEFUL SHORTCUTS)
         ===================================================================== */}
      <section aria-label="Quick navigation actions">
        <div className="student-quick-links grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          <button
            type="button"
            onClick={() => onOpenRadar()}
            className="rounded-xl border border-[#293650] bg-[#121A2F] hover:bg-[#18233B] hover:border-[#8B5CF6]/50 p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
          >
            <div>
              <div className="font-display font-bold text-xs text-[#F8FAFC]">
                Explore
              </div>
              <div className="text-[11px] text-[#A7B4CC] mt-0.5 font-mono tabular-nums">
                {publishedOpportunities.length} published listings
              </div>
            </div>
            <Compass
              className="w-4 h-4 text-[#22D3EE] shrink-0"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => onOpenPassport()}
            className="rounded-xl border border-[#293650] bg-[#121A2F] hover:bg-[#18233B] hover:border-[#8B5CF6]/50 p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
          >
            <div>
              <div className="font-display font-bold text-xs text-[#F8FAFC]">
                My Passport
              </div>
              <div className="text-[11px] text-[#A7B4CC] mt-0.5 font-mono tabular-nums">
                {completeness.overallPercentage}% configured
              </div>
            </div>
            <UserCheck
              className="w-4 h-4 text-[#C4B5FD] shrink-0"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => onOpenTracker('saved')}
            className="rounded-xl border border-[#293650] bg-[#121A2F] hover:bg-[#18233B] hover:border-[#8B5CF6]/50 p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
          >
            <div>
              <div className="font-display font-bold text-xs text-[#F8FAFC]">
                Saved
              </div>
              <div className="text-[11px] text-[#A7B4CC] mt-0.5 font-mono tabular-nums">
                {trackerSummary.savedCount} saved
              </div>
            </div>
            <Bookmark
              className="w-4 h-4 text-[#22D3EE] shrink-0"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => onOpenTracker('applications')}
            className="rounded-xl border border-[#293650] bg-[#121A2F] hover:bg-[#18233B] hover:border-[#8B5CF6]/50 p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
          >
            <div>
              <div className="font-display font-bold text-xs text-[#F8FAFC]">
                Applications
              </div>
              <div className="text-[11px] text-[#A7B4CC] mt-0.5 font-mono tabular-nums">
                {trackerSummary.totalTracked} tracked
              </div>
            </div>
            <Layers
              className="w-4 h-4 text-[#22D3EE] shrink-0"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={() => onOpenTracker('calendar')}
            className="col-span-2 sm:col-span-1 rounded-xl border border-[#293650] bg-[#121A2F] hover:bg-[#18233B] hover:border-[#8B5CF6]/50 p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
          >
            <div>
              <div className="font-display font-bold text-xs text-[#F8FAFC]">
                Upcoming Deadlines
              </div>
              <div className="text-[11px] text-[#A7B4CC] mt-0.5 font-mono tabular-nums">
                {closingSoonItems.length} closing within 30 days
              </div>
            </div>
            <Calendar
              className="w-4 h-4 text-[#FBBF24] shrink-0"
              aria-hidden="true"
            />
          </button>
        </div>
      </section>

      {/* =====================================================================
          A2. DEADLINE INTELLIGENCE · COLLAPSED SECONDARY DISCLOSURE
         ===================================================================== */}
      {(deadlineAttentionSummary.whatNeedsAttention.length > 0 ||
        deadlineAttentionSummary.overdueStudentTasks.length > 0 ||
        deadlineAttentionSummary.groupedDeadlines.expiredOpportunityDeadlines
          .length > 0) && (
        <details
          data-testid="dashboard-deadline-attention-summary"
          className="group rounded-2xl border border-[#293650] bg-[#121A2F] overflow-hidden"
        >
          <summary className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer list-none">
            <div>
              <h2
                id="dashboard-attention-heading"
                className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2"
              >
                <span>What Needs Attention?</span>
                <ChevronDown className="w-4 h-4 text-[#A7B4CC] transition-transform group-open:rotate-180" />
              </h2>
              <p className="text-xs text-[#A7B4CC]">
                Grouped by urgency. Overdue personal tasks are separated from
                expired opportunity deadlines.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[#A7B4CC]">
              <span>
                Closing ≤48h:{' '}
                <strong className="text-[#F87171]">
                  {
                    deadlineAttentionSummary.groupedDeadlines
                      .closingTodayOr48h.length
                  }
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Closing ≤7d:{' '}
                <strong className="text-[#FBBF24]">
                  {
                    deadlineAttentionSummary.groupedDeadlines.closingWithin7d
                      .length
                  }
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Overdue Student Tasks:{' '}
                <strong className="text-[#22D3EE]">
                  {deadlineAttentionSummary.overdueStudentTasks.length}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Expired Deadlines:{' '}
                <strong className="text-[#A7B4CC]">
                  {
                    deadlineAttentionSummary.groupedDeadlines
                      .expiredOpportunityDeadlines.length
                  }
                </strong>
              </span>
            </div>
          </summary>

          {deadlineAttentionSummary.whatNeedsAttention.length > 0 && (
            <div className="px-5 pb-5 pt-2 border-t border-[#293650]/70 grid grid-cols-1 md:grid-cols-2 gap-3">
              {deadlineAttentionSummary.whatNeedsAttention.map((attn) => (
                <div
                  key={attn.id}
                  className="rounded-xl border border-[#293650] bg-[#0B1020] p-4 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          attn.urgencyBadge === 'Critical'
                            ? 'text-[#F87171]'
                            : attn.urgencyBadge === 'High'
                              ? 'text-[#FBBF24]'
                              : 'text-[#22D3EE]'
                        }`}
                      >
                        {attn.urgencyBadge}
                      </span>
                      <span aria-hidden="true" className="text-[#A7B4CC]">
                        ·
                      </span>
                      <span className="text-[#A7B4CC]">
                        {attn.kind === 'overdue_student_task'
                          ? 'Overdue Personal Task'
                          : attn.kind === 'deadline_changed_or_extended'
                            ? 'Deadline Update'
                            : 'Tracked Deadline'}
                      </span>
                    </div>
                    <h3 className="font-display font-bold text-sm text-[#F8FAFC]">
                      {attn.title}
                    </h3>
                    <p className="text-xs text-[#A7B4CC]">{attn.subtitle}</p>
                  </div>
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (attn.opportunityId && attn.targetWorkspace === 'discover') {
                          onInspectOpportunity(attn.opportunityId);
                        } else {
                          onOpenTracker(attn.targetSubTab || 'reminders');
                        }
                      }}
                      className="text-xs font-semibold text-[#22D3EE] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{attn.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </details>
      )}

      {/* =====================================================================
          C. OPPORTUNITIES CLOSING SOON
         ===================================================================== */}
      <section
        aria-labelledby="dashboard-closing-soon-heading"
        className="space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2
              id="dashboard-closing-soon-heading"
              className="font-display font-bold text-xl sm:text-2xl text-[#F8FAFC] tracking-tight"
            >
              Opportunities closing soon
            </h2>
            <p className="text-xs sm:text-sm text-[#A7B4CC] mt-0.5">
              Verified opportunities with confirmed upcoming deadlines, ordered
              by closest deadline first.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenRadar({ sortBy: 'deadline_soonest' })}
            iconRight={<ArrowRight className="w-3.5 h-3.5" />}
          >
            View all by deadline
          </Button>
        </div>

        {closingSoonItems.length === 0 ? (
          <EmptyStateCard
            icon={<Clock className="w-6 h-6" />}
            title="No upcoming fixed deadlines in the current window"
            description="There are currently no opportunities with confirmed upcoming fixed deadlines in the available catalog. Browse the full Opportunity Radar to explore rolling applications and open programs."
            actionLabel="Browse Opportunity Radar"
            onAction={() => onOpenRadar()}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {closingSoonItems.map(
              ({
                opp,
                deadlineMetrics,
                eligibility,
                passportState,
                savedStage,
                hasVerifiedCompensation,
              }) => {
                const catMeta = getCategoryVisualMeta(opp.category);
                const CatIcon = catMeta.icon;
                return (
                  <article
                    key={opp.id}
                    className="rounded-2xl border border-[#293650] bg-[#121A2F] hover:border-[#8B5CF6]/50 p-5 flex flex-col justify-between gap-4 transition-all"
                  >
                    <div className="space-y-3">
                      {/* Top Meta Row: Unboxed text with subtle separators */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A7B4CC]">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <CatIcon
                            className="w-3.5 h-3.5 text-[#22D3EE] shrink-0"
                            aria-hidden="true"
                          />
                          <span className="font-semibold text-[#F8FAFC]">
                            {opp.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[200px]">
                            {opp.organization}
                          </span>
                        </div>
                        <DeadlineIndicator deadline={opp.deadline} />
                      </div>

                      {/* Title */}
                      <h3 className="font-display font-bold text-base sm:text-lg text-[#F8FAFC] leading-snug">
                        <button
                          type="button"
                          onClick={() => onInspectOpportunity(opp.id)}
                          className="text-left hover:text-[#C4B5FD] transition-colors cursor-pointer"
                        >
                          {opp.title}
                        </button>
                      </h3>

                      {/* Key Facts: Deadline date, Location/Work mode, Compensation, Eligibility */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[#A7B4CC]">
                        <EligibilityIndicator
                          status={eligibility.status}
                          passportState={passportState}
                        />
                        <span className="font-mono tabular-nums">
                          Due {opp.deadline} ({deadlineMetrics.label})
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin
                            className="w-3.5 h-3.5 text-[#22D3EE] shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            {opp.workMode === 'Remote'
                              ? 'Remote'
                              : `${opp.location} (${opp.workMode})`}
                          </span>
                        </span>
                        {hasVerifiedCompensation && (
                          <span className="inline-flex items-center gap-1 font-mono text-[#F8FAFC]">
                            <Wallet
                              className="w-3.5 h-3.5 text-[#22D3EE] shrink-0"
                              aria-hidden="true"
                            />
                            <span>{opp.compensation}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="pt-3 border-t border-[#293650]/80 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStage(
                            opp.id,
                            savedStage ? 'Remove' : 'Saved'
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A7B4CC] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                      >
                        <Bookmark
                          className={`w-3.5 h-3.5 ${
                            savedStage
                              ? 'text-[#C4B5FD] fill-[#C4B5FD]'
                              : ''
                          }`}
                          aria-hidden="true"
                        />
                        <span>{savedStage ? `Saved (${savedStage})` : 'Save'}</span>
                      </button>

                      <div className="flex items-center gap-2">
                        {opp.officialUrl && (
                          <a
                            href={opp.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 rounded-xl border border-[#293650] bg-[#0B1020] hover:bg-[#18233B] text-xs font-medium text-[#A7B4CC] hover:text-[#F8FAFC] inline-flex items-center gap-1 transition-colors"
                          >
                            <span>Official Link</span>
                            <ExternalLink
                              className="w-3 h-3"
                              aria-hidden="true"
                            />
                          </a>
                        )}
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => onInspectOpportunity(opp.id)}
                        >
                          View details
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              }
            )}
          </div>
        )}
      </section>

      {/* =====================================================================
          D. RECOMMENDED FOR YOU (DISTINCT INTEREST RELEVANCE vs. ELIGIBILITY)
         ===================================================================== */}
      <section
        aria-labelledby="dashboard-recommended-heading"
        className="space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2
              id="dashboard-recommended-heading"
              className="font-display font-bold text-xl sm:text-2xl text-[#F8FAFC] tracking-tight"
            >
              Recommended for you
            </h2>
            <p className="text-xs sm:text-sm text-[#A7B4CC] mt-0.5">
              Matched to your interests, skills, and preferences, with
              rule-by-rule eligibility evaluated separately against your
              Passport.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {recommendationsResult.potentialMismatchItems &&
              recommendationsResult.potentialMismatchItems.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowPotentialMismatches((v) => !v)}
                >
                  {showPotentialMismatches
                    ? 'Hide potential mismatches'
                    : `Explore potential mismatches (${recommendationsResult.potentialMismatchItems.length})`}
                </Button>
              )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onOpenRadar({ sortBy: 'relevance' })}
              iconRight={<ArrowRight className="w-3.5 h-3.5" />}
            >
              Explore all in Radar
            </Button>
          </div>
        </div>

        {recommendationsResult.catalogSummary && (
          <div className="rounded-xl border border-[#293650] bg-[#121A2F]/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#A7B4CC]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#F8FAFC]">
                Eligibility &amp; Relevance Summary:
              </span>
              <span className="text-[#C4B5FD] font-mono">
                {recommendationsResult.catalogSummary.strongMatchesCount} Eligible &amp; Relevant
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#22D3EE] font-mono">
                {recommendationsResult.catalogSummary.eligibleLowerRelevanceCount} Eligible (Lower Relevance)
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#FBBF24] font-mono">
                {recommendationsResult.catalogSummary.moreInformationNeededCount} More Information Needed
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#F87171] font-mono">
                {recommendationsResult.catalogSummary.potentialMismatchCount} Potential Mismatch (Excluded from feed)
              </span>
            </div>
            <span className="text-[11px] text-[#64748B]">
              Relevance ranks fit only and never guarantees selection
            </span>
          </div>
        )}

        {recommendationsResult.items.length === 0 ? (
          <EmptyStateCard
            icon={<Compass className="w-6 h-6" />}
            title="Complete your Passport to unlock tailored recommendations"
            description="Add your degree, graduation year, skills, and opportunity interests in your Eligibility Passport so EligibleIQ can explain why each listing fits you."
            actionLabel="Complete Eligibility Passport"
            onAction={() => onOpenPassport('education')}
            secondaryAction={
              <Button variant="secondary" size="md" onClick={() => onOpenRadar()}>
                Browse all opportunities
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {recommendationsResult.items.map(
              ({
                opp,
                interestRelevanceLevel,
                eligibility,
                passportState,
                whyRecommended,
                missingFieldPrompt,
                savedStage,
              }) => {
                const catMeta = getCategoryVisualMeta(opp.category);
                const CatIcon = catMeta.icon;
                return (
                  <article
                    key={opp.id}
                    className="rounded-2xl border border-[#293650] bg-[#121A2F] hover:border-[#8B5CF6]/50 p-5 flex flex-col justify-between gap-4 transition-all"
                  >
                    <div className="space-y-3">
                      {/* Top Row: Category · Organization + Save */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#A7B4CC] min-w-0">
                          <CatIcon
                            className="w-3.5 h-3.5 text-[#C4B5FD] shrink-0"
                            aria-hidden="true"
                          />
                          <span className="font-semibold text-[#F8FAFC]">
                            {opp.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[190px]">
                            {opp.organization}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#22D3EE] font-medium">
                            {interestRelevanceLevel}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateStage(
                              opp.id,
                              savedStage ? 'Remove' : 'Saved'
                            )
                          }
                          aria-label={`Save ${opp.title}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#A7B4CC] hover:text-[#F8FAFC] shrink-0 cursor-pointer"
                        >
                          <Bookmark
                            className={`w-3.5 h-3.5 ${
                              savedStage
                                ? 'text-[#C4B5FD] fill-[#C4B5FD]'
                                : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>{savedStage || 'Save'}</span>
                        </button>
                      </div>

                      {/* Title & Summary */}
                      <div className="space-y-1">
                        <h3 className="font-display font-bold text-base sm:text-lg text-[#F8FAFC] leading-snug">
                          <button
                            type="button"
                            onClick={() => onInspectOpportunity(opp.id)}
                            className="text-left hover:text-[#C4B5FD] transition-colors cursor-pointer"
                          >
                            {opp.title}
                          </button>
                        </h3>
                        <p className="text-xs text-[#A7B4CC] line-clamp-2 leading-relaxed">
                          {opp.summary}
                        </p>
                      </div>

                      {/* Explicit 3-Axis Separation: Eligibility Assessment + Deadline + Mode */}
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <EligibilityIndicator
                          status={eligibility.status}
                          passportState={passportState}
                        />
                        <DeadlineIndicator deadline={opp.deadline} />
                        <span className="text-[#A7B4CC]">
                          · {opp.workMode === 'Remote' ? 'Remote' : `${opp.location} (${opp.workMode})`}
                        </span>
                      </div>

                      {/* Why Recommended Explanations (Strictly backed by Passport & Opportunity data) */}
                      <div className="rounded-xl bg-[#0B1020]/70 border border-[#293650] p-3 space-y-1.5">
                        <div className="text-[11px] font-semibold text-[#F8FAFC]">
                          Why this appears for you:
                        </div>
                        <ul className="space-y-1 text-xs text-[#A7B4CC]">
                          {whyRecommended.map((reason, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-1.5 leading-snug"
                            >
                              <CheckCircle2
                                className="w-3.5 h-3.5 text-[#22D3EE] shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                              <span>{reason}</span>
                            </li>
                          ))}
                        </ul>

                        {missingFieldPrompt && (
                          <div className="pt-1.5 flex items-center justify-between gap-2 border-t border-[#293650]/60">
                            <span className="text-[11px] text-[#FBBF24]">
                              {missingFieldPrompt.message}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenPassport(missingFieldPrompt.sectionId)
                              }
                              className="text-[11px] font-semibold text-[#22D3EE] hover:underline shrink-0 cursor-pointer"
                            >
                              Update {missingFieldPrompt.sectionId} →
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Footer */}
                    <div className="pt-3 border-t border-[#293650]/80 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#A7B4CC]">
                        {passportState === 'Likely eligible'
                          ? 'Verify official rules before applying'
                          : 'Check official criteria in detail view'}
                      </span>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => onInspectOpportunity(opp.id)}
                      >
                        View details
                      </Button>
                    </div>
                  </article>
                );
              }
            )}
          </div>
        )}

        {/* SEPARATE EXPLORATION OF POTENTIAL MISMATCHES (Prompt 24 Section 4: Never mixed into eligible recommendations) */}
        {showPotentialMismatches &&
          recommendationsResult.potentialMismatchItems &&
          recommendationsResult.potentialMismatchItems.length > 0 && (
            <div className="rounded-2xl border border-[#F87171]/40 bg-[#121A2F] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#293650] pb-3">
                <div>
                  <h3 className="font-display font-bold text-sm text-[#F87171]">
                    Potential Mismatches · Mandatory Requirement Not Satisfied
                  </h3>
                  <p className="text-xs text-[#A7B4CC]">
                    These opportunities match some of your interests or skills, but at least one confirmed mandatory requirement does not match your Passport.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenPassport('education')}
                >
                  Review Passport
                </Button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {recommendationsResult.potentialMismatchItems.map((mItem) => (
                  <div
                    key={mItem.opp.id}
                    className="rounded-xl border border-[#293650] bg-[#0B1020] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#F8FAFC]">
                          {mItem.opp.organization} · {mItem.opp.category}
                        </span>
                        <span className="text-[#F87171] font-mono text-[11px]">
                          Potential mismatch
                        </span>
                      </div>
                      <h4 className="font-display font-bold text-sm text-[#F8FAFC]">
                        <button
                          type="button"
                          onClick={() => onInspectOpportunity(mItem.opp.id)}
                          className="text-left hover:text-[#C4B5FD] cursor-pointer"
                        >
                          {mItem.opp.title}
                        </button>
                      </h4>
                      <ul className="space-y-1 text-xs text-[#F87171]">
                        {(mItem.mismatchReasons || mItem.whyRecommended).map(
                          (reason, rIdx) => (
                            <li key={rIdx} className="flex items-start gap-1.5">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{reason}</span>
                            </li>
                          )
                        )}
                      </ul>
                    </div>
                    <div className="pt-2 border-t border-[#293650]/60 flex items-center justify-between text-xs">
                      <span className="text-[#A7B4CC] font-mono">
                        Due {mItem.opp.deadline}
                      </span>
                      <button
                        type="button"
                        onClick={() => onInspectOpportunity(mItem.opp.id)}
                        className="font-semibold text-[#22D3EE] hover:underline cursor-pointer"
                      >
                        Inspect requirements →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
      </section>

      {/* =====================================================================
          E, F & G. SECONDARY INFORMATION (COLLAPSED BY DEFAULT TO AVOID CLUTTER)
         ===================================================================== */}
      <details className="group rounded-2xl border border-[#293650] bg-[#121A2F]/80 overflow-hidden">
        <summary className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer list-none">
          <div>
            <span className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
              <span>Recently Added, Program Cycles &amp; Application Progress</span>
              <ChevronDown className="w-4 h-4 text-[#A7B4CC] transition-transform group-open:rotate-180" />
            </span>
            <p className="text-xs text-[#A7B4CC] mt-0.5">
              Expand to review newly verified listings ({newlyDiscoveredResult.items.length}), upcoming schedule ({upcomingTimelineItems.length}), and tracked applications ({trackerSummary.totalTracked}).
            </p>
          </div>
          <span className="text-xs font-semibold text-[#22D3EE]">
            Expand secondary panels
          </span>
        </summary>

        <div className="p-5 pt-4 border-t border-[#293650]/70 space-y-6">
          {/* E. NEWLY DISCOVERED OPPORTUNITIES (GENUINE TIMESTAMPS ONLY) */}
          <section
            aria-labelledby="dashboard-newly-discovered-heading"
            className="space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <h2
                  id="dashboard-newly-discovered-heading"
                  className="font-display font-bold text-lg sm:text-xl text-[#F8FAFC] tracking-tight"
                >
                  {newlyDiscoveredResult.sectionTitle}
                </h2>
                <p className="text-xs text-[#A7B4CC] mt-0.5">
                  {newlyDiscoveredResult.sectionSubtitle}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenRadar({ sortBy: 'newest_discovered' })}
                iconRight={<ArrowRight className="w-3.5 h-3.5" />}
              >
                View all opportunities
              </Button>
            </div>

            {newlyDiscoveredResult.items.length === 0 ? (
              <EmptyStateCard
                icon={<ShieldCheck className="w-6 h-6" />}
                title="No recently verified additions available"
                description="Open the Opportunity Radar to browse all active verified listings."
                actionLabel="Open Opportunity Radar"
                onAction={() => onOpenRadar()}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {newlyDiscoveredResult.items.map(
                  ({
                    opp,
                    verifiedTimestampLabel,
                    eligibility,
                    passportState,
                    savedStage,
                  }) => (
                    <article
                      key={opp.id}
                      className="rounded-2xl border border-[#293650] bg-[#121A2F] hover:border-[#8B5CF6]/50 p-5 flex flex-col justify-between gap-3 transition-all"
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A7B4CC]">
                          <div className="flex items-center gap-1.5">
                            <ShieldCheck
                              className="w-3.5 h-3.5 text-[#22D3EE] shrink-0"
                              aria-hidden="true"
                            />
                            <span className="font-semibold text-[#F8FAFC]">
                              {opp.category}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{opp.organization}</span>
                          </div>
                          {newlyDiscoveredResult.hasReliableTimestamps && (
                            <span className="font-mono text-[11px] text-[#A7B4CC] tabular-nums">
                              Verified {verifiedTimestampLabel}
                            </span>
                          )}
                        </div>

                        <h3 className="font-display font-bold text-base text-[#F8FAFC] leading-snug">
                          <button
                            type="button"
                            onClick={() => onInspectOpportunity(opp.id)}
                            className="text-left hover:text-[#C4B5FD] transition-colors cursor-pointer"
                          >
                            {opp.title}
                          </button>
                        </h3>

                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <EligibilityIndicator
                            status={eligibility.status}
                            passportState={passportState}
                          />
                          <DeadlineIndicator deadline={opp.deadline} />
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#293650]/70 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateStage(opp.id, savedStage ? 'Remove' : 'Saved')
                          }
                          className="text-xs font-medium text-[#A7B4CC] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Bookmark
                            className={`w-3.5 h-3.5 ${
                              savedStage ? 'text-[#C4B5FD] fill-[#C4B5FD]' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>{savedStage || 'Save'}</span>
                        </button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onInspectOpportunity(opp.id)}
                        >
                          Inspect details
                        </Button>
                      </div>
                    </article>
                  )
                )}
              </div>
            )}
          </section>

          {/* F & G. TWO-COLUMN LOWER GRID */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* F. Upcoming Opportunities & Deadlines */}
            <section
              aria-labelledby="dashboard-upcoming-timeline-heading"
              className="lg:col-span-6 rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    id="dashboard-upcoming-timeline-heading"
                    className="font-display font-bold text-lg text-[#F8FAFC]"
                  >
                    Upcoming deadlines &amp; program cycles
                  </h2>
                  <p className="text-xs text-[#A7B4CC]">
                    Application deadlines, personal reminders, and followed annual
                    program windows.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenTracker('calendar')}
                  className="text-xs font-semibold text-[#22D3EE] hover:underline shrink-0 cursor-pointer"
                >
                  Open Calendar →
                </button>
              </div>

              {upcomingTimelineItems.length === 0 ? (
                <div className="rounded-xl border border-[#293650] bg-[#0B1020]/70 p-5 text-center space-y-3">
                  <p className="text-xs text-[#A7B4CC]">
                    Save opportunities or follow annual flagship cycles (like GSoC,
                    SIH, or Mitacs) to see your upcoming schedule here.
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onOpenTracker('calendar')}
                  >
                    Explore Annual Program Cycles
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-[#293650]/70">
                  {upcomingTimelineItems.map((item) => (
                    <div
                      key={item.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className={`font-semibold ${
                              item.itemType === 'application_deadline'
                                ? 'text-[#FBBF24]'
                                : item.itemType === 'personal_reminder'
                                ? 'text-[#C4B5FD]'
                                : 'text-[#22D3EE]'
                            }`}
                          >
                            {item.typeBadgeLabel}
                          </span>
                          <span aria-hidden="true" className="text-[#64748B]">
                            ·
                          </span>
                          <span className="text-[#A7B4CC] truncate">
                            {item.organization}
                          </span>
                        </div>

                        {item.opportunityId ? (
                          <button
                            type="button"
                            onClick={() =>
                              onInspectOpportunity(item.opportunityId!)
                            }
                            className="font-display font-semibold text-sm text-[#F8FAFC] hover:text-[#C4B5FD] text-left transition-colors block truncate cursor-pointer"
                          >
                            {item.title}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenTracker('calendar')}
                            className="font-display font-semibold text-sm text-[#F8FAFC] hover:text-[#22D3EE] text-left transition-colors block truncate cursor-pointer"
                          >
                            {item.title}
                          </button>
                        )}

                        <div className="text-xs font-mono text-[#A7B4CC] tabular-nums">
                          {item.dateLabel}
                        </div>
                      </div>

                      {item.savedStage && (
                        <span className="text-[11px] font-medium text-[#A7B4CC] shrink-0">
                          {item.savedStage}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* G. Application Progress Summary */}
            <section
              aria-labelledby="dashboard-tracker-progress-heading"
              className="lg:col-span-6 rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    id="dashboard-tracker-progress-heading"
                    className="font-display font-bold text-lg text-[#F8FAFC]"
                  >
                    Application progress
                  </h2>
                  <p className="text-xs text-[#A7B4CC]">
                    Summary of your saved and active applications across canonical
                    tracker stages.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenTracker('applications')}
                  className="text-xs font-semibold text-[#22D3EE] hover:underline shrink-0 cursor-pointer"
                >
                  Full Tracker →
                </button>
              </div>

              {/* 4-Stage Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-[#293650] bg-[#0B1020]/80 p-3">
                  <div className="text-[11px] text-[#A7B4CC]">Saved</div>
                  <div className="font-mono font-bold text-xl text-[#F8FAFC] tabular-nums mt-0.5">
                    {trackerSummary.savedCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[#293650] bg-[#0B1020]/80 p-3">
                  <div className="text-[11px] text-[#A7B4CC]">Preparing</div>
                  <div className="font-mono font-bold text-xl text-[#FBBF24] tabular-nums mt-0.5">
                    {trackerSummary.inProgressCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[#293650] bg-[#0B1020]/80 p-3">
                  <div className="text-[11px] text-[#A7B4CC]">Applied</div>
                  <div className="font-mono font-bold text-xl text-[#22D3EE] tabular-nums mt-0.5">
                    {trackerSummary.submittedCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[#293650] bg-[#0B1020]/80 p-3">
                  <div className="text-[11px] text-[#A7B4CC]">Interview / Final</div>
                  <div className="font-mono font-bold text-xl text-[#C4B5FD] tabular-nums mt-0.5">
                    {trackerSummary.activeStageCount +
                      trackerSummary.completedCount}
                  </div>
                </div>
              </div>

              {trackerSummary.totalTracked === 0 ? (
                <div className="rounded-xl border border-[#293650] bg-[#0B1020]/70 p-5 space-y-2.5">
                  <div className="font-display font-bold text-sm text-[#F8FAFC]">
                    Start tracking your applications
                  </div>
                  <p className="text-xs text-[#A7B4CC] leading-relaxed">
                    Bookmark any opportunity in the Radar to track document
                    preparation, submission deadlines, online assessments, and
                    interviews in one place.
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onOpenRadar()}
                    >
                      Find an opportunity to save
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={onOpenCollections}
                    >
                      Browse Collections
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-[#293650]/70">
                  {trackerSummary.recentApplications.map((app) => (
                    <div
                      key={app.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => onInspectOpportunity(app.opportunityId)}
                          className="font-display font-semibold text-sm text-[#F8FAFC] hover:text-[#C4B5FD] text-left truncate block cursor-pointer"
                        >
                          {app.opportunityTitle}
                        </button>
                        <div className="flex items-center gap-2 text-xs text-[#A7B4CC]">
                          <span className="truncate">{app.organization}</span>
                          <span aria-hidden="true">·</span>
                          <DeadlineIndicator deadline={app.deadline} />
                        </div>
                      </div>

                      <select
                        aria-label={`Update application stage for ${app.opportunityTitle}`}
                        value={app.stage}
                        onChange={(e) =>
                          onUpdateStage(
                            app.opportunityId,
                            e.target.value as ApplicationStage
                          )
                        }
                        className="bg-[#0B1020] border border-[#293650] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#F8FAFC] shrink-0 cursor-pointer"
                      >
                        {APPLICATION_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </details>

      <StudentPlanUpgradeModal
        isOpen={isUpgradeModalOpen}
        onClose={() => setIsUpgradeModalOpen(false)}
      />
    </div>
  );
}
