'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion, useReducedMotion } from 'motion/react';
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
  ChevronDown,
  Layers,
  Sparkles,
  CheckSquare,
  GitFork,
} from 'lucide-react';
const StudentPlanUpgradeModal = dynamic(
  () => import('./StudentPlanUpgradeModal').then((mod) => mod.StudentPlanUpgradeModal),
  { ssr: false }
);
import { EmptyStateHorizonArtwork } from '@/components/D04Illustrations';
import styles from '@/components/StudentJourneyD04.module.css';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from '@/components/ExperienceState';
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
  getCategoryVisualMeta,
} from '@/components/ui/design-system';
import type { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import { buildDeadlineAttentionSummary } from '@/lib/tracker/deadline-notification-engine';
import {
  PROGRAMS,
  getProgramConditionLabel,
  getProgramOutcomeLabel,
  selectRelevantProgramsForProfile,
} from '@/lib/discovery/program-directory';

export interface StudentDashboardWorkspaceProps {
  opportunities: OpportunityRecord[];
  isCatalogueLoading?: boolean;
  isCatalogueRefreshing?: boolean;
  catalogueLastUpdatedAt?: string | null;
  catalogueError?: string | null;
  isOffline?: boolean;
  onRetryCatalogue?: () => void;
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
  isCatalogueLoading = false,
  isCatalogueRefreshing = false,
  catalogueLastUpdatedAt = null,
  catalogueError = null,
  isOffline = false,
  onRetryCatalogue,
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
  const prefersReducedMotion = useReducedMotion();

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

  const recurringPathwayMatches = useMemo(
    () => selectRelevantProgramsForProfile(PROGRAMS, profile).slice(0, 4),
    [profile]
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

  const personalTaskItems = useMemo(
    () =>
      upcomingTimelineItems.filter(
        (item) =>
          item.itemType === 'personal_reminder' ||
          item.itemType === 'application_deadline' ||
          item.itemType === 'program_cycle' ||
          item.itemType === 'opportunity_start'
      ),
    [upcomingTimelineItems]
  );

  const isBrandNewUser =
    !profile.onboardingCompleted &&
    applications.length === 0 &&
    (!profile.degree || !profile.degree.trim());

  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);

  const handlePriorityActionTrigger = (action: (typeof priorityActions)[number]) => {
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
  };

  return (
    <div
      className="eiq-dashboard student-journey space-y-8 pb-10"
      data-testid="student-dashboard-workspace"
    >
      {/* =====================================================================
          A. EXPRESSIVE WELCOME HERO & COMPACT PASSPORT INDICATOR
         ===================================================================== */}
      <section
        aria-labelledby="dashboard-welcome-heading"
        className={`eiq-dashboard-welcome ${styles.dashboardHeroSurface}`}
      >
        {opportunities.length > 0 && (isCatalogueRefreshing || catalogueError || isOffline) ? (
          <div className="mb-4">
            <RefreshFreshnessBar
              isRefreshing={isCatalogueRefreshing}
              isOffline={isOffline}
              errorMessage={catalogueError}
              lastUpdatedAt={catalogueLastUpdatedAt}
              onRefresh={onRetryCatalogue}
              label="Verified catalogue"
            />
          </div>
        ) : null}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--eiq-muted)]">
              <span className="font-bold uppercase tracking-wider text-[var(--eiq-primary)]">
                My Dashboard
              </span>
              <span aria-hidden="true">·</span>
              <span>{isAuthenticated ? 'Synced workspace' : 'Local browser session'}</span>
              <button
                type="button"
                onClick={() => setIsUpgradeModalOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border border-[var(--eiq-border-strong)] hover:opacity-90 transition cursor-pointer"
              >
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                <span>Scholar Pro</span>
              </button>
            </div>

            <h1
              id="dashboard-welcome-heading"
              className="font-display font-bold text-[var(--eiq-ink)] tracking-tight"
            >
              {studentFirstName ? (
                <>
                  Welcome back, <em className="sj-serif-accent text-[var(--eiq-primary)]">{studentFirstName}.</em>
                </>
              ) : (
                <>
                  Your next <em className="sj-serif-accent text-[var(--eiq-primary)]">opportunity</em> starts here.
                </>
              )}
            </h1>

            <p className="text-sm sm:text-base text-[var(--eiq-muted)] leading-relaxed max-w-xl">
              One clear next move, verified matches tailored to your Passport, and approaching dates at a glance.
            </p>
          </div>

          {/* Compact Eligibility Passport Pill Card */}
          <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-4 sm:p-5 w-full lg:w-auto lg:min-w-[340px] space-y-3 shadow-[var(--eiq-shadow-sm)]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
                <span className="font-display font-bold text-sm text-[var(--eiq-ink)]">
                  Eligibility Passport
                </span>
              </div>
              <span className="font-mono text-xs font-bold text-[var(--eiq-primary)] tabular-nums">
                {completeness.overallPercentage}%
              </span>
            </div>

            <div
              className="w-full h-2 rounded-full bg-[var(--eiq-soft)] overflow-hidden"
              role="progressbar"
              aria-valuenow={completeness.overallPercentage}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Eligibility Passport completeness"
            >
              <div
                className="h-full bg-[var(--eiq-action)] transition-all duration-200"
                style={{ width: `${completeness.overallPercentage}%` }}
              />
            </div>

            <p className="text-xs text-[var(--eiq-muted)] leading-relaxed">
              {profile.degree && profile.graduationYear
                ? `${profile.degree}${profile.branch ? ` · ${profile.branch}` : ''} · Class of ${profile.graduationYear}`
                : 'Complete your degree & skills to sharpen matching.'}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenPassport()}
                className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{completeness.overallPercentage < 100 ? 'Finish Passport' : 'Edit Passport'}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <Button
                variant="primary"
                size="sm"
                onClick={() => onOpenRadar()}
                iconRight={<ArrowRight className="w-3.5 h-3.5" />}
              >
                Explore Radar
              </Button>
            </div>
          </div>
        </div>

        {(isBrandNewUser || recommendationsResult.personalizationStatusMessage) && (
          <div className="mt-5 pt-4 border-t border-[var(--eiq-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-start sm:items-center gap-2 text-[var(--eiq-muted)]">
              <AlertCircle className="w-4 h-4 text-[var(--color-warning-text)] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <span>
                {recommendationsResult.personalizationStatusMessage ||
                  'Personalization improves once your Passport has your degree and skills - browse anytime meanwhile.'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="secondary" size="sm" onClick={() => onOpenPassport('education')}>
                Complete Passport
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* =====================================================================
          B. PRIORITY 1 — ONE USEFUL NEXT ACTION
         ===================================================================== */}
      {priorityActions.length === 0 ? completeness.overallPercentage < 100 && (
        <section
          className="eiq-dashboard-focus eiq-dashboard-start"
          aria-labelledby="dashboard-start-heading"
        >
          <div className="max-w-2xl">
            <span className="eiq-focus-kicker">Your next move</span>
            <h2 id="dashboard-start-heading">
              {isBrandNewUser ? (
                <>
                  Build your <em className="sj-serif-accent text-[var(--eiq-primary)]">Eligibility Passport.</em>
                </>
              ) : (
                <>
                  Explore a <em className="sj-serif-accent text-[var(--eiq-primary)]">new pathway.</em>
                </>
              )}
            </h2>
            <p>
              {isBrandNewUser
                ? 'Select your degree and skills in two minutes, or jump straight into recurring flagship programs and career pathways.'
                : 'No urgent action pending right now. Discover recurring annual cohorts or explore your career pathway map.'}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <Button
                variant="primary"
                onClick={() => (isBrandNewUser ? onOpenPassport('education') : onOpenRadar())}
                iconRight={<ArrowRight className="w-4 h-4" />}
              >
                {isBrandNewUser ? 'Get started' : 'Explore opportunities'}
              </Button>
              <Link
                href="/programs"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--eiq-surface)] hover:bg-[var(--eiq-soft)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] transition-colors"
              >
                <Compass className="w-3.5 h-3.5 text-[var(--eiq-primary)]" aria-hidden="true" />
                <span>Recurring Programs</span>
              </Link>
              <Link
                href="/career-pathways"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--eiq-surface)] hover:bg-[var(--eiq-soft)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] transition-colors"
              >
                <GitFork className="w-3.5 h-3.5 text-[var(--eiq-blue)]" aria-hidden="true" />
                <span>Career Pathways</span>
              </Link>
            </div>
          </div>
          {recommendationsResult.items.length > 0 && (
            <EmptyStateHorizonArtwork className="w-44 shrink-0 hidden md:block" />
          )}
        </section>
      ) : (
        <section aria-labelledby="dashboard-priority-heading" className="space-y-3">
          {(() => {
            const topAction = priorityActions[0];
            const isHighUrgency = topAction.urgency === 'high';
            const secondaryActions = priorityActions.slice(1);
            return (
              <div className="space-y-3">
                <motion.div
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
                  className="eiq-dashboard-focus flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 max-w-2xl">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-bold uppercase tracking-wider ${
                          isHighUrgency ? 'text-[var(--color-error)]' : 'text-[var(--eiq-primary)]'
                        }`}
                      >
                        {isHighUrgency ? 'Time-sensitive action' : 'Your next move'}
                      </span>
                      <span aria-hidden="true" className="text-[var(--eiq-muted)]">·</span>
                      <span className="sj-serif-accent text-sm text-[var(--eiq-muted)]">
                        Top priority
                      </span>
                    </div>
                    <h2 id="dashboard-priority-heading" className="font-display font-bold text-[var(--eiq-ink)]">
                      {topAction.title}
                    </h2>
                    <p className="text-sm text-[var(--eiq-muted)] leading-relaxed">
                      {topAction.description}
                    </p>
                  </div>

                  <div className="shrink-0">
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => handlePriorityActionTrigger(topAction)}
                      iconRight={<ArrowRight className="w-4 h-4" />}
                    >
                      {topAction.ctaLabel}
                    </Button>
                  </div>
                </motion.div>

                {secondaryActions.length > 0 && (
                  <details className={`group ${styles.disclosurePanel}`}>
                    <summary className={styles.disclosureSummary}>
                      <span>
                        More suggested actions ({secondaryActions.length})
                      </span>
                      <ChevronDown className="w-4 h-4 text-[var(--eiq-muted)] transition-transform group-open:rotate-180" />
                    </summary>
                    <div className={`${styles.disclosureBody} grid grid-cols-1 md:grid-cols-3 gap-3`}>
                      {secondaryActions.map((action) => (
                        <div
                          key={action.id}
                          className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-4 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <h3 className="font-display font-bold text-sm text-[var(--eiq-ink)]">
                              {action.title}
                            </h3>
                            <p className="text-xs text-[var(--eiq-muted)] leading-relaxed">
                              {action.description}
                            </p>
                          </div>
                          <div className="flex justify-end">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handlePriorityActionTrigger(action)}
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
          C. PRIORITY 2 — PERSONALIZED OPPORTUNITIES FOR YOU
         ===================================================================== */}
      <section aria-labelledby="dashboard-recommended-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2
              id="dashboard-recommended-heading"
              className="font-display font-bold text-2xl sm:text-3xl text-[var(--eiq-ink)] tracking-tight"
            >
              Personalized <em className="sj-serif-accent text-[var(--eiq-primary)]">matches</em>
            </h2>
            <p className="text-sm text-[var(--eiq-muted)] mt-0.5">
              Ranked by fit to your goals, with eligibility rules evaluated separately against your Passport.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenRadar({ sortBy: 'relevance' })}
            iconRight={<ArrowRight className="w-3.5 h-3.5" />}
          >
            Explore all in Radar
          </Button>
        </div>

        {isCatalogueLoading && opportunities.length === 0 ? (
          <ExperienceState
            kind="loading"
            variant="section"
            headingLevel="h3"
            skeleton="cards"
            skeletonCount={3}
            title="Loading verified matches"
            description="Evaluating live published opportunities against your Eligibility Passport."
          />
        ) : (isOffline || catalogueError) && opportunities.length === 0 ? (
          <ExperienceState
            kind={isOffline ? 'offline' : 'unavailable'}
            variant="section"
            headingLevel="h3"
            title={
              isOffline
                ? 'Offline connection'
                : 'Verified catalogue temporarily unavailable'
            }
            description={sanitizeUserFacingError(
              catalogueError,
              'Your Eligibility Passport and saved applications are intact. Retry when connected to refresh live matches.'
            )}
            onRetry={onRetryCatalogue}
            retryLabel="Retry catalogue"
            secondaryActionHref="/programs"
            secondaryActionLabel="Recurring programs"
          />
        ) : recommendationsResult.items.length === 0 ? (
          <ExperienceState
            kind={
              opportunities.length === 0
                ? 'empty'
                : completeness.overallPercentage < 60
                  ? 'missing-profile'
                  : 'no-matches'
            }
            variant="section"
            headingLevel="h3"
            title={
              opportunities.length === 0
                ? 'No active catalogue matches published right now'
                : completeness.overallPercentage < 60
                  ? 'Complete your Passport for tailored matches'
                  : 'No direct match openings under current filters'
            }
            description={
              opportunities.length === 0
                ? 'Verified opportunities appear here as live listings are published. Explore recurring annual cohorts or career pathways meanwhile.'
                : completeness.overallPercentage < 60
                  ? 'Add your degree, graduation year, and skills in your Passport to evaluate eligibility accurately.'
                  : 'Broaden your goals in Passport or explore full Discover filters and recurring annual cohorts.'
            }
            onSecondaryAction={
              opportunities.length === 0
                ? () => onOpenRadar({ sortBy: 'relevance' })
                : () => onOpenPassport('education')
            }
            secondaryActionLabel={
              opportunities.length === 0 ? 'Explore Radar' : 'Update Passport'
            }
            actionHref="/programs"
            actionLabel="Recurring programs"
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
                  <article data-listing={opp.category}
                    key={opp.id}
                    className={`${styles.dashboardSurfaceCard} p-5 flex flex-col justify-between gap-4`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--eiq-muted)] min-w-0">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border font-semibold ${catMeta.badgeClass}`}>
                            <CatIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{opp.category}</span>
                          </span>
                          <span className="truncate max-w-[180px] font-medium">{opp.organization}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[var(--eiq-primary)] font-semibold">{interestRelevanceLevel}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onUpdateStage(opp.id, savedStage ? 'Remove' : 'Saved')}
                          aria-label={`Save ${opp.title}`}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] text-xs font-semibold text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] shrink-0 cursor-pointer"
                        >
                          <Bookmark
                            className={`w-3.5 h-3.5 ${
                              savedStage ? 'text-[var(--eiq-primary)] fill-[var(--eiq-primary)]' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>{savedStage || 'Save'}</span>
                        </button>
                      </div>

                      <div className="space-y-1">
                        <h3 className="font-display font-bold text-lg text-[var(--eiq-ink)] leading-snug">
                          <button
                            type="button"
                            onClick={() => onInspectOpportunity(opp.id)}
                            className="text-left hover:text-[var(--eiq-primary)] transition-colors cursor-pointer"
                          >
                            {opp.title}
                          </button>
                        </h3>
                        <p className="text-xs sm:text-sm text-[var(--eiq-muted)] line-clamp-2 leading-relaxed">
                          {opp.summary}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <EligibilityIndicator status={eligibility.status} passportState={passportState} />
                        <DeadlineIndicator deadline={opp.deadline} />
                        <span className="text-[var(--eiq-muted)]">
                          · {opp.workMode === 'Remote' ? 'Remote' : `${opp.location} (${opp.workMode})`}
                        </span>
                      </div>

                      {whyRecommended.length > 0 && (
                        <div className="rounded-xl bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] p-3 space-y-1.5">
                          <ul className="space-y-1 text-xs text-[var(--eiq-muted)]">
                            {whyRecommended.slice(0, 2).map((reason, idx) => (
                              <li key={idx} className="flex items-start gap-2 leading-snug">
                                <CheckCircle2
                                  className="w-3.5 h-3.5 text-[var(--eiq-primary)] shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <span>{reason}</span>
                              </li>
                            ))}
                          </ul>

                          {missingFieldPrompt && (
                            <div className="pt-1.5 flex items-center justify-between gap-2 border-t border-[var(--eiq-border)]">
                              <span className="text-xs text-[var(--color-warning-text)]">
                                {missingFieldPrompt.message}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenPassport(missingFieldPrompt.sectionId)}
                                className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline shrink-0 cursor-pointer"
                              >
                                Update {missingFieldPrompt.sectionId} →
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[var(--eiq-border)] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-[var(--eiq-muted)]">
                        {passportState === 'Likely eligible'
                          ? 'Verify official rules before applying'
                          : 'Check official criteria in detail view'}
                      </span>
                      <Button variant="primary" size="sm" onClick={() => onInspectOpportunity(opp.id)}>
                        View details
                      </Button>
                    </div>
                  </article>
                );
              }
            )}
          </div>
        )}

        {/* Collapsed Catalog Breakdown & Potential Mismatches */}
        {(recommendationsResult.catalogSummary ||
          (recommendationsResult.potentialMismatchItems &&
            recommendationsResult.potentialMismatchItems.length > 0)) && (
          <details className={`group ${styles.disclosurePanel}`}>
            <summary className={styles.disclosureSummary}>
              <span className="flex items-center gap-2">
                <span>Eligibility breakdown &amp; mismatches</span>
                {recommendationsResult.catalogSummary && (
                  <span className="text-xs font-mono font-normal text-[var(--eiq-muted)]">
                    ({recommendationsResult.catalogSummary.strongMatchesCount} strong ·{' '}
                    {recommendationsResult.catalogSummary.potentialMismatchCount} mismatches)
                  </span>
                )}
              </span>
              <ChevronDown className="w-4 h-4 text-[var(--eiq-muted)] transition-transform group-open:rotate-180 shrink-0" />
            </summary>

            <div className={`${styles.disclosureBody} space-y-4`}>
              {recommendationsResult.catalogSummary && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--eiq-muted)]">
                  <div className="flex flex-wrap items-center gap-3 font-mono">
                    <span className="text-[var(--color-success)] font-semibold">
                      {recommendationsResult.catalogSummary.strongMatchesCount} Eligible &amp; Relevant
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--eiq-blue)]">
                      {recommendationsResult.catalogSummary.eligibleLowerRelevanceCount} Eligible (Lower Fit)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--color-warning-text)]">
                      {recommendationsResult.catalogSummary.moreInformationNeededCount} More Info Needed
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--color-error)]">
                      {recommendationsResult.catalogSummary.potentialMismatchCount} Potential Mismatch
                    </span>
                  </div>
                  <span>Fit ranking never guarantees selection</span>
                </div>
              )}

              {recommendationsResult.potentialMismatchItems &&
                recommendationsResult.potentialMismatchItems.length > 0 && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {recommendationsResult.potentialMismatchItems.map((mItem) => (
                      <div
                        key={mItem.opp.id}
                        className="rounded-xl border border-[var(--color-error-border)] bg-[var(--eiq-canvas)] p-4 flex flex-col justify-between gap-2"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[var(--eiq-ink)]">
                              {mItem.opp.organization} · {mItem.opp.category}
                            </span>
                            <span className="text-[var(--color-error)] font-mono font-semibold">
                              Mismatch
                            </span>
                          </div>
                          <h4 className="font-display font-bold text-sm text-[var(--eiq-ink)]">
                            <button
                              type="button"
                              onClick={() => onInspectOpportunity(mItem.opp.id)}
                              className="text-left hover:text-[var(--eiq-primary)] cursor-pointer"
                            >
                              {mItem.opp.title}
                            </button>
                          </h4>
                          <ul className="space-y-1 text-xs text-[var(--color-error)]">
                            {(mItem.mismatchReasons || mItem.whyRecommended).map((reason, rIdx) => (
                              <li key={rIdx} className="flex items-start gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{reason}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="pt-2 border-t border-[var(--eiq-border)] flex items-center justify-between text-xs">
                          <span className="text-[var(--eiq-muted)] font-mono">Due {mItem.opp.deadline}</span>
                          <button
                            type="button"
                            onClick={() => onInspectOpportunity(mItem.opp.id)}
                            className="font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
                          >
                            Inspect criteria →
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          </details>
        )}

        {/* Distinct Recurring & Hidden Pathways block tailored to Passport */}
        {recurringPathwayMatches.length > 0 && (
          <div className="pt-2 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-lg text-[var(--eiq-ink)]">
                  Hidden &amp; recurring pathways for your Passport
                </h3>
                <p className="text-xs text-[var(--eiq-muted)]">
                  Recurring program guides aligned with your stage, degree, and exams (separate from
                  live open postings).
                </p>
              </div>
              <Link
                href="/programs"
                className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1"
              >
                <span>All recurring programs ({PROGRAMS.length})</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {recurringPathwayMatches.map(({ program, reasons }) => (
                <article
                  key={program.slug}
                  className={`${styles.dashboardSurfaceCard} p-4 flex flex-col justify-between gap-3`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--eiq-primary)]">
                        {getProgramOutcomeLabel(program)}
                      </span>
                      <span className="text-[var(--eiq-muted)] font-mono">
                        {getProgramConditionLabel(program)}
                      </span>
                    </div>
                    <h4 className="font-display font-bold text-base text-[var(--eiq-ink)] leading-snug">
                      <Link
                        href={`/programs/${program.slug}`}
                        className="hover:text-[var(--eiq-primary)] transition-colors"
                      >
                        {program.name}
                      </Link>
                    </h4>
                    <p className="text-xs text-[var(--eiq-muted)]">{program.organization}</p>
                    {reasons.length > 0 && (
                      <p className="text-xs text-[var(--eiq-ink)] leading-snug">
                        {reasons.join(' ')}
                      </p>
                    )}
                  </div>
                  <div className="pt-2 border-t border-[var(--eiq-border)] flex items-center justify-between text-xs">
                    <span className="text-[var(--eiq-muted)] truncate pr-2">
                      {program.formatNote}
                    </span>
                    <Link
                      href={`/programs/${program.slug}`}
                      className="font-semibold text-[var(--eiq-primary)] hover:underline shrink-0 inline-flex items-center gap-1"
                    >
                      <span>Guide</span>
                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* =====================================================================
          D. PRIORITY 3 — APPROACHING DEADLINES & UPCOMING PERSONAL TASKS
         ===================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Approaching Deadlines */}
        <section
          aria-labelledby="dashboard-closing-soon-heading"
          className="lg:col-span-7 space-y-4"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2
                id="dashboard-closing-soon-heading"
                className="font-display font-bold text-2xl text-[var(--eiq-ink)] tracking-tight"
              >
                Approaching <em className="sj-serif-accent text-[var(--eiq-coral)]">deadlines</em>
              </h2>
              <p className="text-xs sm:text-sm text-[var(--eiq-muted)] mt-0.5">
                Verified upcoming deadlines ordered soonest first.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onOpenRadar({ sortBy: 'deadline_soonest' })}
              iconRight={<ArrowRight className="w-3.5 h-3.5" />}
            >
              All deadlines
            </Button>
          </div>

          {closingSoonItems.length === 0 ? (
            <div className={styles.dashboardEmptyBox}>
              <Clock className="w-7 h-7 text-[var(--eiq-primary)]" aria-hidden="true" />
              <div className="space-y-1 max-w-md">
                <h3 className="font-display font-bold text-base text-[var(--eiq-ink)]">
                  No fixed deadlines closing within 30 days
                </h3>
                <p className="text-xs sm:text-sm text-[var(--eiq-muted)]">
                  Check annual recurring program windows or browse rolling openings across your career pathways.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link
                  href="/programs"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--eiq-action)] text-white text-xs font-semibold"
                >
                  <span>Recurring Programs</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  href="/career-pathways"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--eiq-surface)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)]"
                >
                  <span>Career Pathways</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5">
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
                    <article data-listing={opp.category}
                      key={opp.id}
                      className={`${styles.dashboardSurfaceCard} p-5 flex flex-col justify-between gap-3.5`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--eiq-muted)]">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <CatIcon className="w-3.5 h-3.5 text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
                            <span className="font-semibold text-[var(--eiq-ink)]">{opp.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[190px]">{opp.organization}</span>
                          </div>
                          <DeadlineIndicator deadline={opp.deadline} />
                        </div>

                        <h3 className="font-display font-bold text-base sm:text-lg text-[var(--eiq-ink)] leading-snug">
                          <button
                            type="button"
                            onClick={() => onInspectOpportunity(opp.id)}
                            className="text-left hover:text-[var(--eiq-primary)] transition-colors cursor-pointer"
                          >
                            {opp.title}
                          </button>
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[var(--eiq-muted)]">
                          <EligibilityIndicator status={eligibility.status} passportState={passportState} />
                          <span className="font-mono tabular-nums">
                            Due {opp.deadline} ({deadlineMetrics.label})
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[var(--eiq-blue)] shrink-0" aria-hidden="true" />
                            <span>
                              {opp.workMode === 'Remote' ? 'Remote' : `${opp.location} (${opp.workMode})`}
                            </span>
                          </span>
                          {hasVerifiedCompensation && (
                            <span className="inline-flex items-center gap-1 font-mono text-[var(--eiq-ink)]">
                              <Wallet className="w-3.5 h-3.5 text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
                              <span>{opp.compensation}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[var(--eiq-border)] flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onUpdateStage(opp.id, savedStage ? 'Remove' : 'Saved')}
                          className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[34px] text-xs font-semibold text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] transition-colors cursor-pointer"
                        >
                          <Bookmark
                            className={`w-3.5 h-3.5 ${
                              savedStage ? 'text-[var(--eiq-primary)] fill-[var(--eiq-primary)]' : ''
                            }`}
                            aria-hidden="true"
                          />
                          <span>{savedStage ? `Saved (${savedStage})` : 'Save'}</span>
                        </button>

                        <div className="flex flex-wrap items-center gap-2">
                          {opp.officialUrl && (
                            <a
                              href={opp.officialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] text-xs font-semibold text-[var(--eiq-ink)] inline-flex items-center gap-1 transition-colors"
                            >
                              <span>Official Link</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          )}
                          <Button variant="primary" size="sm" onClick={() => onInspectOpportunity(opp.id)}>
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

        {/* Right: Upcoming Personal Tasks & Schedule */}
        <section
          aria-labelledby="dashboard-upcoming-tasks-heading"
          className="lg:col-span-5 space-y-4"
        >
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2
                id="dashboard-upcoming-tasks-heading"
                className="font-display font-bold text-2xl text-[var(--eiq-ink)] tracking-tight"
              >
                Upcoming <em className="sj-serif-accent text-[var(--eiq-blue)]">tasks</em>
              </h2>
              <p className="text-xs sm:text-sm text-[var(--eiq-muted)] mt-0.5">
                Personal reminders, saved checks &amp; followed cycles.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenTracker('reminders')}
              className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline shrink-0 cursor-pointer"
            >
              Open Reminders →
            </button>
          </div>

          <div className={`${styles.dashboardSurfaceCard} p-5 space-y-4`}>
            {/* Overdue Personal Tasks (kept strictly distinct from expired deadlines) */}
            {deadlineAttentionSummary.overdueStudentTasks.length > 0 && (
              <div className="rounded-xl border border-[var(--color-error-border)] bg-[var(--color-error-bg)] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--color-error)]">
                  <span className="inline-flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Overdue Personal Tasks ({deadlineAttentionSummary.overdueStudentTasks.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenTracker('reminders')}
                    className="underline cursor-pointer"
                  >
                    Resolve
                  </button>
                </div>
                <ul className="space-y-1.5 text-xs text-[var(--eiq-ink)]">
                  {deadlineAttentionSummary.overdueStudentTasks.slice(0, 3).map((task) => (
                    <li key={task.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{task.title}</span>
                      <span className="font-mono text-[var(--color-error)] shrink-0">{task.dueDateKey}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {personalTaskItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--eiq-border-strong)] bg-[var(--eiq-soft-alt)] p-5 text-center space-y-3">
                <CheckSquare className="w-6 h-6 text-[var(--eiq-primary)] mx-auto" aria-hidden="true" />
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-sm text-[var(--eiq-ink)]">
                    No upcoming personal tasks yet
                  </h3>
                  <p className="text-xs text-[var(--eiq-muted)] leading-relaxed">
                    Save an opportunity to add prep reminders, or follow annual cycles like GSoC &amp; SIH.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <Link
                    href="/programs"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--eiq-surface)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] hover:border-[var(--eiq-primary)]"
                  >
                    <span>Recurring Programs</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                  <Link
                    href="/career-pathways"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--eiq-surface)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] hover:border-[var(--eiq-primary)]"
                  >
                    <span>Career Pathways</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[var(--eiq-border)]">
                {personalTaskItems.map((item) => (
                  <div
                    key={item.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={`font-semibold ${
                            item.itemType === 'application_deadline'
                              ? 'text-[var(--color-error)]'
                              : item.itemType === 'personal_reminder'
                                ? 'text-[var(--eiq-primary)]'
                                : 'text-[var(--eiq-blue)]'
                          }`}
                        >
                          {item.typeBadgeLabel}
                        </span>
                        <span aria-hidden="true" className="text-[var(--eiq-muted)]">·</span>
                        <span className="text-[var(--eiq-muted)] truncate">{item.organization}</span>
                      </div>

                      {item.opportunityId ? (
                        <button
                          type="button"
                          onClick={() => onInspectOpportunity(item.opportunityId!)}
                          className="font-display font-semibold text-sm text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] text-left transition-colors block truncate cursor-pointer"
                        >
                          {item.title}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenTracker('calendar')}
                          className="font-display font-semibold text-sm text-[var(--eiq-ink)] hover:text-[var(--eiq-blue)] text-left transition-colors block truncate cursor-pointer"
                        >
                          {item.title}
                        </button>
                      )}

                      <div className="text-xs font-mono text-[var(--eiq-muted)] tabular-nums">
                        {item.dateLabel}
                      </div>
                    </div>

                    {item.savedStage && (
                      <span className="text-xs font-semibold text-[var(--eiq-muted)] shrink-0">
                        {item.savedStage}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* =====================================================================
          E. COLLAPSED SECONDARY METRICS, ATTENTION GROUPING & RECENTLY VERIFIED
         ===================================================================== */}
      <div className="space-y-3">
        {(deadlineAttentionSummary.whatNeedsAttention.length > 0 ||
          deadlineAttentionSummary.overdueStudentTasks.length > 0 ||
          deadlineAttentionSummary.groupedDeadlines.expiredOpportunityDeadlines.length > 0) && (
          <details
            data-testid="dashboard-deadline-attention-summary"
            className={`group ${styles.disclosurePanel}`}
          >
            <summary className={styles.disclosureSummary}>
              <div className="flex flex-wrap items-center gap-3">
                <span>Deadline Attention Summary</span>
                <span className="text-xs font-mono font-normal text-[var(--eiq-muted)]">
                  ≤48h: {deadlineAttentionSummary.groupedDeadlines.closingTodayOr48h.length} · ≤7d:{' '}
                  {deadlineAttentionSummary.groupedDeadlines.closingWithin7d.length} · Overdue tasks:{' '}
                  {deadlineAttentionSummary.overdueStudentTasks.length}
                </span>
              </div>
              <ChevronDown className="w-4 h-4 text-[var(--eiq-muted)] transition-transform group-open:rotate-180 shrink-0" />
            </summary>

            {deadlineAttentionSummary.whatNeedsAttention.length > 0 && (
              <div className={`${styles.disclosureBody} grid grid-cols-1 md:grid-cols-2 gap-3`}>
                {deadlineAttentionSummary.whatNeedsAttention.map((attn) => (
                  <div
                    key={attn.id}
                    className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-4 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`font-bold ${
                            attn.urgencyBadge === 'Critical'
                              ? 'text-[var(--color-error)]'
                              : attn.urgencyBadge === 'High'
                                ? 'text-[var(--color-warning-text)]'
                                : 'text-[var(--eiq-blue)]'
                          }`}
                        >
                          {attn.urgencyBadge}
                        </span>
                        <span aria-hidden="true" className="text-[var(--eiq-muted)]">·</span>
                        <span className="text-[var(--eiq-muted)]">
                          {attn.kind === 'overdue_student_task'
                            ? 'Overdue Personal Task'
                            : attn.kind === 'deadline_changed_or_extended'
                              ? 'Deadline Update'
                              : 'Tracked Deadline'}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-sm text-[var(--eiq-ink)]">
                        {attn.title}
                      </h3>
                      <p className="text-xs text-[var(--eiq-muted)]">{attn.subtitle}</p>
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
                        className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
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

        <details className={`group ${styles.disclosurePanel}`}>
          <summary className={styles.disclosureSummary}>
            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
              <span>Application Metrics, Shortcuts &amp; Recently Added</span>
              <span className="text-xs font-normal text-[var(--eiq-muted)]">
                ({trackerSummary.totalTracked} tracked · {newlyDiscoveredResult.items.length} recently verified)
              </span>
            </div>
            <ChevronDown className="w-4 h-4 text-[var(--eiq-muted)] transition-transform group-open:rotate-180 shrink-0" />
          </summary>

          <div className={`${styles.disclosureBody} space-y-6`}>
            {/* Compact Quick Shortcuts */}
            <div className="student-quick-links grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenRadar()}
                className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <div>
                  <div className="font-display font-bold text-xs text-[var(--eiq-ink)]">Explore</div>
                  <div className="text-xs text-[var(--eiq-muted)] mt-0.5 font-mono tabular-nums">
                    {publishedOpportunities.length} listings
                  </div>
                </div>
                <Compass className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onOpenPassport()}
                className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <div>
                  <div className="font-display font-bold text-xs text-[var(--eiq-ink)]">My Passport</div>
                  <div className="text-xs text-[var(--eiq-muted)] mt-0.5 font-mono tabular-nums">
                    {completeness.overallPercentage}% ready
                  </div>
                </div>
                <UserCheck className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onOpenTracker('saved')}
                className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <div>
                  <div className="font-display font-bold text-xs text-[var(--eiq-ink)]">Saved</div>
                  <div className="text-xs text-[var(--eiq-muted)] mt-0.5 font-mono tabular-nums">
                    {trackerSummary.savedCount} saved
                  </div>
                </div>
                <Bookmark className="w-4 h-4 text-[var(--eiq-blue)] shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onOpenTracker('applications')}
                className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <div>
                  <div className="font-display font-bold text-xs text-[var(--eiq-ink)]">Tracker</div>
                  <div className="text-xs text-[var(--eiq-muted)] mt-0.5 font-mono tabular-nums">
                    {trackerSummary.totalTracked} active
                  </div>
                </div>
                <Layers className="w-4 h-4 text-[var(--eiq-blue)] shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => onOpenTracker('calendar')}
                className="col-span-2 sm:col-span-1 rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3.5 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer"
              >
                <div>
                  <div className="font-display font-bold text-xs text-[var(--eiq-ink)]">Calendar</div>
                  <div className="text-xs text-[var(--eiq-muted)] mt-0.5 font-mono tabular-nums">
                    {closingSoonItems.length} closing
                  </div>
                </div>
                <Calendar className="w-4 h-4 text-[var(--eiq-coral)] shrink-0" aria-hidden="true" />
              </button>
            </div>

            {/* Secondary Application Progress Metrics */}
            <section
              aria-labelledby="dashboard-tracker-progress-heading"
              className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    id="dashboard-tracker-progress-heading"
                    className="font-display font-bold text-base text-[var(--eiq-ink)]"
                  >
                    Application progress
                  </h2>
                  <p className="text-xs text-[var(--eiq-muted)]">
                    Pipeline breakdown across saved, preparing, applied, and interview stages.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenTracker('applications')}
                  className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline shrink-0 cursor-pointer"
                >
                  Full Tracker →
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-3">
                  <div className="text-xs text-[var(--eiq-muted)]">Saved</div>
                  <div className="font-mono font-bold text-xl text-[var(--eiq-ink)] tabular-nums mt-0.5">
                    {trackerSummary.savedCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-3">
                  <div className="text-xs text-[var(--eiq-muted)]">Preparing</div>
                  <div className="font-mono font-bold text-xl text-[var(--color-warning-text)] tabular-nums mt-0.5">
                    {trackerSummary.inProgressCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-3">
                  <div className="text-xs text-[var(--eiq-muted)]">Applied</div>
                  <div className="font-mono font-bold text-xl text-[var(--eiq-blue)] tabular-nums mt-0.5">
                    {trackerSummary.submittedCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-3">
                  <div className="text-xs text-[var(--eiq-muted)]">Interview / Final</div>
                  <div className="font-mono font-bold text-xl text-[var(--eiq-primary)] tabular-nums mt-0.5">
                    {trackerSummary.activeStageCount + trackerSummary.completedCount}
                  </div>
                </div>
              </div>

              {trackerSummary.totalTracked === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[var(--eiq-muted)]">
                    Bookmark opportunities to track prep, forms, and interviews.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="primary" size="sm" onClick={() => onOpenRadar()}>
                      Find opportunities
                    </Button>
                    <Button variant="secondary" size="sm" onClick={onOpenCollections}>
                      Browse Collections
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-[var(--eiq-border)]">
                  {trackerSummary.recentApplications.map((app) => (
                    <div
                      key={app.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => onInspectOpportunity(app.opportunityId)}
                          className="font-display font-semibold text-sm text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] text-left break-words block cursor-pointer"
                        >
                          {app.opportunityTitle}
                        </button>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--eiq-muted)]">
                          <span className="truncate">{app.organization}</span>
                          <span aria-hidden="true">·</span>
                          <DeadlineIndicator deadline={app.deadline} />
                        </div>
                      </div>

                      <select
                        aria-label={`Update application stage for ${app.opportunityTitle}`}
                        value={app.stage}
                        onChange={(e) =>
                          onUpdateStage(app.opportunityId, e.target.value as ApplicationStage)
                        }
                        className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-lg px-3 py-2 sm:py-1.5 text-base sm:text-xs font-semibold text-[var(--eiq-ink)] shrink-0 cursor-pointer"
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

            {/* Recently Discovered / Verified Additions */}
            <section
              aria-labelledby="dashboard-newly-discovered-heading"
              className="space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h2
                    id="dashboard-newly-discovered-heading"
                    className="font-display font-bold text-base text-[var(--eiq-ink)]"
                  >
                    {newlyDiscoveredResult.sectionTitle}
                  </h2>
                  <p className="text-xs text-[var(--eiq-muted)]">
                    {newlyDiscoveredResult.sectionSubtitle}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onOpenRadar({ sortBy: 'newest_discovered' })}
                  iconRight={<ArrowRight className="w-3.5 h-3.5" />}
                >
                  View all
                </Button>
              </div>

              {newlyDiscoveredResult.items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--eiq-muted)]">
                  <span>No recently verified additions available right now.</span>
                  <div className="flex items-center gap-2">
                    <Link href="/programs" className="font-semibold text-[var(--eiq-primary)] hover:underline">
                      Recurring Programs →
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {newlyDiscoveredResult.items.map(
                    ({ opp, verifiedTimestampLabel, eligibility, passportState, savedStage }) => (
                      <article data-listing={opp.category}
                        key={opp.id}
                        className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--eiq-muted)]">
                            <div className="flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 text-[var(--color-success)] shrink-0" aria-hidden="true" />
                              <span className="font-semibold text-[var(--eiq-ink)]">{opp.category}</span>
                              <span aria-hidden="true">·</span>
                              <span>{opp.organization}</span>
                            </div>
                            {newlyDiscoveredResult.hasReliableTimestamps && (
                              <span className="font-mono text-xs tabular-nums">
                                Verified {verifiedTimestampLabel}
                              </span>
                            )}
                          </div>

                          <h3 className="font-display font-bold text-sm text-[var(--eiq-ink)] leading-snug">
                            <button
                              type="button"
                              onClick={() => onInspectOpportunity(opp.id)}
                              className="text-left hover:text-[var(--eiq-primary)] transition-colors cursor-pointer"
                            >
                              {opp.title}
                            </button>
                          </h3>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <EligibilityIndicator status={eligibility.status} passportState={passportState} />
                            <DeadlineIndicator deadline={opp.deadline} />
                          </div>
                        </div>

                        <div className="pt-2.5 border-t border-[var(--eiq-border)] flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onUpdateStage(opp.id, savedStage ? 'Remove' : 'Saved')}
                            className="min-h-[44px] sm:min-h-[34px] text-xs font-semibold text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${
                                savedStage ? 'text-[var(--eiq-primary)] fill-[var(--eiq-primary)]' : ''
                              }`}
                              aria-hidden="true"
                            />
                            <span>{savedStage || 'Save'}</span>
                          </button>
                          <Button variant="secondary" size="sm" onClick={() => onInspectOpportunity(opp.id)}>
                            Inspect
                          </Button>
                        </div>
                      </article>
                    )
                  )}
                </div>
              )}
            </section>
          </div>
        </details>
      </div>

      <StudentPlanUpgradeModal
        isOpen={isUpgradeModalOpen}
        onClose={() => setIsUpgradeModalOpen(false)}
      />
    </div>
  );
}
