'use client';

import OpportunityBadge from '@/components/ui/OpportunityBadge';
import React, { useState, useMemo, useId } from 'react';
import Link from 'next/link';
import {
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Bookmark,
  ShieldCheck,
  Clock,
  FileText,
  ListChecks,
  Flag,
  Share2,
  Maximize2,
  Minimize2,
  Bell,
  HelpCircle,
  ChevronRight,
  RotateCcw,
  Trash2,
  UserCheck,
  Sparkles,
  Columns3,
} from 'lucide-react';
import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  ApplicationStage,
  OpportunityCategory,
  ReportReason,
  APPLICATION_STAGES,
  RECURRING_PROGRAMS,
} from '@/lib/opportunities-data';
import {
  resolveOpportunityDetailTarget,
  evaluateDetailedDeadlineStatus,
  resolvePrimaryAction,
  buildComprehensiveEligibilityBreakdown,
  resolveBenefitsOverview,
  buildApplicationSteps,
  buildDocumentReadinessChecklist,
  buildTrustAndVerificationSummary,
  getRelatedOpportunities,
} from '@/lib/detail/detail-engine';
import {
  DocumentReadinessStatus,
  RequirementMatchOutcome,
} from '@/lib/detail/detail-types';
import {
  getOpportunityChecklistState,
  updateDocumentChecklistItem,
  resetOpportunityChecklist,
} from '@/lib/detail/checklist-storage';
import {
  evaluateCanonicalDeadlineIntelligence,
  ReminderOffsetKey,
  ScheduledOpportunityReminder,
} from '@/lib/tracker/tracker-calendar-engine';
import {
  AccessibleModal,
  Button,
  DeadlineIndicator,
  EmptyStateCard,
  InlineAlert,
  OpportunityCard,
  TextInput,
  TextareaInput,
} from '@/components/ui/design-system';

import { NOT_APPLIED_REASONS, canRecordNotApplied, reportForNotAppliedReason, type NotAppliedReason } from '@/lib/tracker/application-feedback';

export interface OpportunityDetailDrawerProps {
  inspectedOppId: string | null;
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  isAdmin?: boolean;
  allowDemoData?: boolean;
  onClose: () => void;
  onSelectOpportunity: (oppId: string) => void;
  onSaveOrUpdateApplication: (
    opp: OpportunityRecord,
    stage: ApplicationStage,
    notes?: string,
    reminderDate?: string,
    notAppliedReason?: NotAppliedReason | null
  ) => Promise<void> | void;
  onRemoveApplication: (oppId: string) => Promise<void> | void;
  onReportOpportunity: (opp: OpportunityRecord, reason?: ReportReason, details?: string) => void;
  onNavigateToPassport: (section?: 'education' | 'skills' | 'goals' | 'preferences') => void;
  onToggleFollowProgram?: (programId: string) => Promise<void> | void;
  onExploreCategory?: (category: OpportunityCategory) => void;
  onShowToast?: (msg: string) => void;
  onOpenTrackerEntry?: (oppId: string) => void;
  onCreatePersonalReminder?: (
    opp: OpportunityRecord,
    reminderDate: string,
    noteText?: string
  ) => void;
  scheduledReminders?: ScheduledOpportunityReminder[];
  onToggleScheduledReminderOffset?: (
    opp: OpportunityRecord,
    offsetKey: Exclude<ReminderOffsetKey, 'custom'>
  ) => void;
}

const READINESS_STATUS_LABELS: Record<DocumentReadinessStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  ready: 'Ready',
  not_applicable: 'Not applicable',
};

export default function OpportunityDetailDrawer({
  inspectedOppId,
  opportunities,
  profile,
  applications,
  isAdmin = false,
  allowDemoData = false,
  onClose,
  onSelectOpportunity,
  onSaveOrUpdateApplication,
  onRemoveApplication,
  onReportOpportunity,
  onNavigateToPassport,
  onToggleFollowProgram,
  onExploreCategory,
  onShowToast,
  onOpenTrackerEntry,
  onCreatePersonalReminder,
  scheduledReminders = [],
  onToggleScheduledReminderOffset,
}: OpportunityDetailDrawerProps) {
  const trackerFormId = useId();
  const [isExpandedWidth, setIsExpandedWidth] = useState(false);
  const [externalClickPromptOppId, setExternalClickPromptOppId] = useState<
    string | null
  >(null);
  const [feedbackChoice, setFeedbackChoice] = useState<{ oppId: string; reason: NotAppliedReason | '' } | null>(null);
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [checklistRevision, setChecklistRevision] = useState(0);

  const [draftTrackerNotes, setDraftTrackerNotes] = useState<
    Record<string, string>
  >({});
  const [draftTrackerDate, setDraftTrackerDate] = useState<
    Record<string, string>
  >({});
  const [draftTrackerRefId, setDraftTrackerRefId] = useState<
    Record<string, string>
  >({});
  const [showTrackerEditorForId, setShowTrackerEditorForId] = useState<
    string | null
  >(null);

  const resolved = useMemo(() => {
    return resolveOpportunityDetailTarget(opportunities, inspectedOppId, {
      isAdmin,
      allowDemoData,
    });
  }, [opportunities, inspectedOppId, isAdmin, allowDemoData]);

  const opp = resolved.opp;

  const savedRecord = useMemo(() => {
    if (!opp) return undefined;
    return applications.find((a) => a.opportunityId === opp.id);
  }, [opp, applications]);

  const deadlineStatus = useMemo(() => {
    if (!opp) return null;
    return evaluateDetailedDeadlineStatus(opp);
  }, [opp]);

  const canonicalDeadline = useMemo(() => {
    if (!opp) return null;
    return evaluateCanonicalDeadlineIntelligence({ opportunity: opp });
  }, [opp]);

  const primaryAction = useMemo(() => {
    if (!opp || !deadlineStatus) return null;
    return resolvePrimaryAction(opp, deadlineStatus);
  }, [opp, deadlineStatus]);

  const eligibilityBreakdown = useMemo(() => {
    if (!opp) return null;
    return buildComprehensiveEligibilityBreakdown(opp, profile);
  }, [opp, profile]);

  const benefitsOverview = useMemo(() => {
    if (!opp) return null;
    return resolveBenefitsOverview(opp);
  }, [opp]);

  const applicationSteps = useMemo(() => {
    if (!opp) return null;
    return buildApplicationSteps(opp);
  }, [opp]);

  const documentChecklist = useMemo(() => {
    if (!opp) return null;
    void checklistRevision;
    const savedState = getOpportunityChecklistState(opp.id);
    return buildDocumentReadinessChecklist(opp, savedState);
  }, [opp, checklistRevision]);

  const trustSummary = useMemo(() => {
    if (!opp) return null;
    return buildTrustAndVerificationSummary(opp);
  }, [opp]);

  const relatedResult = useMemo(() => {
    if (!opp) return null;
    return getRelatedOpportunities({
      currentOpp: opp,
      allOpportunities: opportunities,
      profile,
      applications,
      maxResults: 3,
    });
  }, [opp, opportunities, profile, applications]);

  const matchedRecurringProgram = useMemo(() => {
    if (!opp) return null;
    const titleLower = opp.title.toLowerCase();
    const orgLower = opp.organization.toLowerCase();
    return (
      RECURRING_PROGRAMS.find(
        (prog) =>
          titleLower.includes(prog.name.toLowerCase().split(' ')[0]) ||
          orgLower.includes(prog.organization.toLowerCase().split(' ')[0]) ||
          prog.category === opp.category
      ) || null
    );
  }, [opp]);

  if (!inspectedOppId) {
    return null;
  }

  if (
    resolved.status !== 'available' ||
    !opp ||
    !deadlineStatus ||
    !primaryAction ||
    !eligibilityBreakdown ||
    !benefitsOverview ||
    !applicationSteps ||
    !documentChecklist ||
    !trustSummary ||
    !relatedResult
  ) {
    const unavailableTitle =
      resolved.status === 'unpublished'
        ? 'Opportunity Unavailable for Public Viewing'
        : resolved.status === 'demo_excluded'
        ? 'Synthetic Demonstration Fixture'
        : 'Opportunity Not Found';

    return (
      <AccessibleModal
        isOpen={true}
        onClose={onClose}
        maxWidthClass="max-w-xl"
        title={unavailableTitle}
        subtitle={`Requested identifier: ${resolved.requestedId || 'None'}`}
      >
        <div className="space-y-4">
          <InlineAlert
            variant={resolved.status === 'unpublished' ? 'warning' : 'error'}
            title={
              resolved.status === 'unpublished'
                ? 'Verification or review in progress'
                : resolved.status === 'demo_excluded'
                ? 'Isolated from public student feed'
                : 'Listing unavailable or removed'
            }
            message={resolved.message}
          />
          <EmptyStateCard
            title="Explore active verified opportunities"
            description="Return to the Opportunity Radar workspace to browse open internships, scholarships, fellowships, exams, and hackathons matched to your Opportunity Passport."
            actionLabel="Return to Opportunity Radar"
            onAction={onClose}
          />
        </div>
      </AccessibleModal>
    );
  }

  const canRecordOutcome = !opp.isDemoData && canRecordNotApplied(savedRecord?.stage, savedRecord?.appliedAt);
  const isExternalPromptVisible = canRecordOutcome && externalClickPromptOppId === opp.id;
  const isTrackerEditorOpen = showTrackerEditorForId === opp.id;

  const currentNotesValue =
    draftTrackerNotes[opp.id] !== undefined
      ? draftTrackerNotes[opp.id]
      : savedRecord?.notes || '';
  const currentDateValue =
    draftTrackerDate[opp.id] !== undefined
      ? draftTrackerDate[opp.id]
      : savedRecord?.reminderDate || opp.deadline;
  const currentRefValue = draftTrackerRefId[opp.id] || '';

  const handleCopyShareLink = () => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/opportunities/${encodeURIComponent(opp.slug || opp.id)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).catch(() => {});
    }
    if (onShowToast) {
      onShowToast('Copied public opportunity link to clipboard.');
    }
  };

  const handleChecklistStatusChange = (
    docId: string,
    status: DocumentReadinessStatus
  ) => {
    updateDocumentChecklistItem(opp.id, docId, { status });
    setChecklistRevision((r) => r + 1);
  };

  const handleChecklistNoteChange = (docId: string, personalNote: string) => {
    updateDocumentChecklistItem(opp.id, docId, { personalNote });
    setChecklistRevision((r) => r + 1);
  };

  const handleSaveTrackerDetails = async (stageOverride?: ApplicationStage) => {
    const targetStage = stageOverride || savedRecord?.stage || 'Saved';
    const combinedNotes = currentRefValue.trim()
      ? `[Ref: ${currentRefValue.trim()}] ${currentNotesValue.trim()}`.trim()
      : currentNotesValue.trim();

    await onSaveOrUpdateApplication(
      opp,
      targetStage,
      combinedNotes,
      currentDateValue
    );
    if (onCreatePersonalReminder && currentDateValue) {
      onCreatePersonalReminder(opp, currentDateValue, combinedNotes);
    }
    setShowTrackerEditorForId(null);
  };

  const renderOutcomeBadge = (
    outcome: RequirementMatchOutcome,
    label: string
  ) => {
    if (outcome === 'matches') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-success)]">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    }
    if (outcome === 'conflicts') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-error)]">
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-warning-text)]">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  };

  const readyDocsCount = documentChecklist.items.filter(
    (d) => d.status === 'ready' || d.status === 'not_applicable'
  ).length;

  return (
    <AccessibleModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass={isExpandedWidth ? 'max-w-6xl' : 'max-w-4xl'}
      title={opp.title}
      subtitle={opp.summary}
      headerKicker={
        <div data-listing={opp.category} className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--eiq-muted)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <OpportunityBadge category={opp.category} />
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[var(--eiq-ink)]">
              {opp.organization}
            </span>
            <span aria-hidden="true">·</span>
            <span>{opp.classification}</span>
            <span aria-hidden="true">·</span>
            <span>
              {opp.location} ({opp.workMode})
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-semibold ${
                trustSummary.trustTone === 'emerald'
                  ? 'text-[var(--eiq-primary)]'
                  : trustSummary.trustTone === 'teal'
                  ? 'text-[var(--color-success)]'
                  : trustSummary.trustTone === 'amber'
                  ? 'text-[var(--color-warning-text)]'
                  : 'text-[var(--eiq-muted)]'
              }`}
            >
              {trustSummary.plainTrustLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[11px]">
              Verified: {trustSummary.lastVerifiedLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/opportunity-comparison?compare=${encodeURIComponent(opp.id)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] sm:min-h-[34px] text-xs sm:text-[11px] font-medium text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] bg-[var(--eiq-soft-alt)] hover:bg-[var(--eiq-soft)] border border-[var(--eiq-border)] rounded-lg transition-colors"
              title="Compare this opportunity side by side"
            >
              <Columns3 className="w-3.5 h-3.5 sm:w-3 sm:h-3" aria-hidden="true" />
              <span>Compare</span>
            </Link>
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] sm:min-h-[34px] text-xs sm:text-[11px] font-medium text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] bg-[var(--eiq-soft-alt)] hover:bg-[var(--eiq-soft)] border border-[var(--eiq-border)] rounded-lg transition-colors cursor-pointer"
              title="Copy shareable link to this opportunity"
            >
              <Share2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" aria-hidden="true" />
              <span>Share link</span>
            </button>
            <button
              type="button"
              onClick={() => setIsExpandedWidth((prev) => !prev)}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] bg-[var(--eiq-soft-alt)] hover:bg-[var(--eiq-soft)] border border-[var(--eiq-border)] rounded-lg transition-colors cursor-pointer"
              title={
                isExpandedWidth
                  ? 'Switch to standard drawer width'
                  : 'Expand to wide preparation workspace'
              }
            >
              {isExpandedWidth ? (
                <>
                  <Minimize2 className="w-3 h-3" aria-hidden="true" />
                  <span>Standard View</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                  <span>Wide View</span>
                </>
              )}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-6 text-xs text-[var(--eiq-muted)]">
        {opp.isDemoData && (
          <InlineAlert
            variant="warning"
            title="Demonstration Record (Synthetic Fixture, Demo Data)"
            message="This record was generated by the Ingestion & Verification Pipeline demonstration workflow. It is isolated from public student discovery feeds."
          />
        )}
        {deadlineStatus.isExpiredOrClosed && (
          <InlineAlert
            variant="error"
            title={deadlineStatus.headline}
            message={deadlineStatus.sublabel}
          />
        )}
        {trustSummary.materialChangeNotice && (
          <InlineAlert
            variant="warning"
            title="Important Changes Awaiting Reviewer Confirmation"
            message={`${trustSummary.materialChangeNotice.summary} (Detected: ${trustSummary.materialChangeNotice.detectedAt})`}
          />
        )}
        {trustSummary.isTemporarilyUnavailable &&
          trustSummary.unavailableExplanation && (
            <InlineAlert
              variant="warning"
              title="Source Temporarily Unreachable · Showing Last Verified Details"
              message={trustSummary.unavailableExplanation}
            />
          )}
        {trustSummary.isStale &&
          !trustSummary.isTemporarilyUnavailable &&
          trustSummary.staleExplanation && (
            <InlineAlert
              variant="warning"
              title="Information May Be Outdated"
              message={trustSummary.staleExplanation}
            />
          )}

        {/* =========================================================
            SECTION 2 - PRIMARY ACTION AREA, PRE-APPLICATION SUMMARY & TRACKER
           ========================================================= */}
        <section
          aria-label="Primary actions and pre-application summary"
          className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pb-4 border-b border-[var(--eiq-border)]">
            <div>
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Eligibility Assessment
              </div>
              <div
                className={`font-bold mt-0.5 ${
                  eligibilityBreakdown.overallStatus === 'Eligible'
                    ? 'text-[var(--color-success)]'
                    : eligibilityBreakdown.overallStatus === 'Not eligible'
                    ? 'text-[var(--color-error)]'
                    : 'text-[var(--color-warning-text)]'
                }`}
              >
                {eligibilityBreakdown.plainHeading}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Deadline &amp; Status
              </div>
              <div className="font-mono tabular-nums font-bold text-[var(--eiq-ink)] mt-0.5">
                {deadlineStatus.deadlineDateLabel}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Required Documents
              </div>
              <div className="font-bold text-[var(--eiq-ink)] mt-0.5">
                {documentChecklist.isSupportedBySource
                  ? `${readyDocsCount} / ${documentChecklist.items.length} ready (${documentChecklist.items.length} listed)`
                  : 'Check official notice'}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Official Destination
              </div>
              <div className="font-bold text-[var(--eiq-ink)] mt-0.5 truncate">
                {primaryAction.externalDomain || opp.sourceName}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {primaryAction.disabled || !primaryAction.targetUrl ? (
                  <button
                    type="button"
                    disabled
                    className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[var(--eiq-muted)] bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] rounded-xl inline-flex items-center gap-1.5 cursor-not-allowed opacity-70"
                  >
                    <span>{primaryAction.label}</span>
                  </button>
                ) : (
                  <a
                    href={primaryAction.targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => { if (canRecordOutcome) { setFeedbackChoice(null); setExternalClickPromptOppId(opp.id); } }}
                    className={`px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-full inline-flex items-center gap-1.5 transition-colors ${
                      deadlineStatus.isExpiredOrClosed
                        ? 'bg-[var(--eiq-soft-alt)] hover:bg-[var(--eiq-soft)] text-[var(--eiq-ink)] border border-[var(--eiq-border)]'
                        : 'bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white shadow-[var(--eiq-shadow-glow)]'
                    }`}
                  >
                    <span>{primaryAction.label}</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}

                {primaryAction.secondaryNotificationUrl && (
                  <a
                    href={primaryAction.secondaryNotificationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 min-h-[44px] sm:min-h-[38px] text-xs font-semibold text-[var(--eiq-ink)] bg-[var(--eiq-soft-alt)] hover:bg-[var(--eiq-soft)] border border-[var(--eiq-border)] rounded-xl inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>View official notification</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
              <p className="text-[11px] text-[var(--eiq-muted)]">
                {primaryAction.helperText}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!savedRecord ? (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => onSaveOrUpdateApplication(opp, 'Saved')}
                  iconLeft={
                    <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                  }
                >
                  Save Opportunity
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl px-3 py-1.5 min-h-[44px]">
                    <Bookmark
                      className="w-3.5 h-3.5 text-[var(--eiq-primary)] fill-[var(--eiq-primary)]"
                      aria-hidden="true"
                    />
                    <span className="text-[11px] font-semibold text-[var(--eiq-muted)]">
                      Status:
                    </span>
                    <select
                      aria-label="Application Tracker Stage"
                      value={savedRecord.stage}
                      onChange={(e) =>
                        onSaveOrUpdateApplication(
                          opp,
                          e.target.value as ApplicationStage,
                          savedRecord.notes,
                          savedRecord.reminderDate
                        )
                      }
                      className="text-base sm:text-xs font-bold text-[var(--eiq-ink)] bg-transparent focus:outline-none cursor-pointer py-1"
                    >
                      {APPLICATION_STAGES.map((st) => (
                        <option key={st} value={st} className="bg-[var(--eiq-surface)] text-[var(--eiq-ink)]">
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    className="!min-h-[44px] sm:!min-h-[34px]"
                    onClick={() =>
                      setShowTrackerEditorForId(
                        isTrackerEditorOpen ? null : opp.id
                      )
                    }
                  >
                    {isTrackerEditorOpen ? 'Hide Notes' : 'Notes & Reminder'}
                  </Button>

                  {onOpenTrackerEntry && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="!min-h-[44px] sm:!min-h-[34px]"
                      onClick={() => {
                        onClose();
                        onOpenTrackerEntry(opp.id);
                      }}
                    >
                      Open in Tracker
                    </Button>
                  )}

                  <button
                    type="button"
                    onClick={() => onRemoveApplication(opp.id)}
                    className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 text-[var(--eiq-muted)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-bg)] rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer"
                    title="Remove from Saved & Application Tracker"
                    aria-label="Remove from Saved & Application Tracker"
                  >
                    <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {canRecordOutcome && !isExternalPromptVisible && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {savedRecord?.notAppliedReason && (
                <span className="text-xs text-[var(--eiq-muted)]">
                  Not applied: {NOT_APPLIED_REASONS[savedRecord.notAppliedReason]}
                </span>
              )}
              <Button variant="secondary" size="sm" onClick={() => {
                setFeedbackChoice(null);
                setExternalClickPromptOppId(opp.id);
              }}>Record application outcome</Button>
            </div>
          )}

          {isExternalPromptVisible && (
            <div className="bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] rounded-xl p-4 space-y-3">
              <div>
                <div className="font-semibold text-[var(--eiq-ink)]">Did you apply for this opportunity?</div>
                <p className="text-xs text-[var(--eiq-muted)] mt-1">
                  Your answer updates your private tracker. Opening an official link does not count as applying.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="sm" disabled={feedbackSaving} onClick={async () => {
                  setFeedbackSaving(true);
                  try {
                    await onSaveOrUpdateApplication(opp, 'Applied', savedRecord?.notes, savedRecord?.reminderDate, null);
                    setExternalClickPromptOppId(null);
                    setFeedbackChoice(null);
                  } finally { setFeedbackSaving(false); }
                }}>Mark as Applied</Button>
                <Button variant="secondary" size="sm" disabled={feedbackSaving} onClick={() =>
                  setFeedbackChoice({ oppId: opp.id, reason: savedRecord?.notAppliedReason ?? '' })
                }>Not applied</Button>
                <button type="button" disabled={feedbackSaving} onClick={() => {
                  setExternalClickPromptOppId(null);
                  setFeedbackChoice(null);
                }} className="px-2 py-1 min-h-[36px] text-xs text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]">Dismiss</button>
              </div>
              {feedbackChoice?.oppId === opp.id && (
                <div className="space-y-2">
                  <label htmlFor={trackerFormId + '-reason'} className="block text-sm font-medium text-[var(--eiq-ink)]">Why did you not apply?</label>
                  <select
                    id={trackerFormId + '-reason'}
                    value={feedbackChoice.reason}
                    disabled={feedbackSaving}
                    onChange={(event) => setFeedbackChoice({ oppId: opp.id, reason: event.target.value as NotAppliedReason | '' })}
                    className="w-full min-h-[44px] rounded-lg border border-[var(--eiq-border)] bg-[var(--eiq-surface)] text-[var(--eiq-ink)] px-3 text-sm"
                  >
                    <option value="">Select a reason</option>
                    {Object.entries(NOT_APPLIED_REASONS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                  {feedbackChoice.reason && reportForNotAppliedReason(feedbackChoice.reason) && (
                    <p className="text-xs text-[var(--eiq-muted)]">You can also confirm a report for moderator review. This does not automatically close the listing.</p>
                  )}
                  <Button variant="primary" size="sm" disabled={!feedbackChoice.reason || feedbackSaving} onClick={async () => {
                    const reason = feedbackChoice.reason;
                    if (!reason || !canRecordOutcome) return;
                    setFeedbackSaving(true);
                    try {
                      await onSaveOrUpdateApplication(opp, savedRecord?.stage ?? 'Interested', savedRecord?.notes, savedRecord?.reminderDate, reason);
                      setExternalClickPromptOppId(null);
                      setFeedbackChoice(null);
                      const report = reportForNotAppliedReason(reason);
                      if (report) {
                        onClose();
                        onReportOpportunity(opp, report.reason, report.details);
                      }
                    } finally { setFeedbackSaving(false); }
                  }}>{feedbackChoice.reason && reportForNotAppliedReason(feedbackChoice.reason) ? 'Save reason & review report' : 'Save reason'}</Button>
                </div>
              )}
            </div>
          )}

          {isTrackerEditorOpen && (
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-4 space-y-3">
              <div className="font-semibold text-[var(--eiq-ink)]">
                Personal Application Tracker Details (Synced to your account)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`${trackerFormId}-date`}
                    className="block text-[11px] font-semibold text-[var(--eiq-muted)] mb-1"
                  >
                    Reminder / Target Date
                  </label>
                  <TextInput
                    id={`${trackerFormId}-date`}
                    type="date"
                    value={currentDateValue}
                    onChange={(e) =>
                      setDraftTrackerDate((prev) => ({
                        ...prev,
                        [opp.id]: e.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${trackerFormId}-ref`}
                    className="block text-[11px] font-semibold text-[var(--eiq-muted)] mb-1"
                  >
                    Official Portal Reference / Application ID (Optional)
                  </label>
                  <TextInput
                    id={`${trackerFormId}-ref`}
                    placeholder="e.g., ISRO-NRSC-2026-84920"
                    value={currentRefValue}
                    onChange={(e) =>
                      setDraftTrackerRefId((prev) => ({
                        ...prev,
                        [opp.id]: e.target.value,
                      }))
                    }
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor={`${trackerFormId}-notes`}
                  className="block text-[11px] font-semibold text-[var(--eiq-muted)] mb-1"
                >
                  Personal Preparation Notes
                </label>
                <TextareaInput
                  id={`${trackerFormId}-notes`}
                  rows={2}
                  placeholder="Record HoD NOC status, referral contact, or test slot details..."
                  value={currentNotesValue}
                  onChange={(e) =>
                    setDraftTrackerNotes((prev) => ({
                      ...prev,
                      [opp.id]: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowTrackerEditorForId(null)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleSaveTrackerDetails()}
                >
                  Save Tracker Notes
                </Button>
              </div>
            </div>
          )}
        </section>

        {/* =========================================================
            SECTION 3 - DEADLINE & APPLICATION STATUS
           ========================================================= */}
        <section
          aria-label="Deadline and application timeline"
          className="border border-[var(--eiq-border)] rounded-2xl p-4 sm:p-5 space-y-3 bg-[var(--eiq-canvas)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--eiq-blue)]" aria-hidden="true" />
              <span>Deadline &amp; Application Window</span>
            </h3>
            <DeadlineIndicator deadline={opp.deadline} />
          </div>

          <p className="text-[var(--eiq-muted)]">{deadlineStatus.sublabel}</p>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--eiq-muted)]">Opening Date</div>
              <div className="font-mono tabular-nums font-semibold text-[var(--eiq-ink)] mt-0.5">
                {deadlineStatus.openingDateLabel}
              </div>
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Application Deadline
              </div>
              <div className="font-mono tabular-nums font-semibold text-[var(--eiq-ink)] mt-0.5">
                {canonicalDeadline?.istDisplayLabel ||
                  deadlineStatus.deadlineDateLabel}
              </div>
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--eiq-muted)]">Time Remaining</div>
              <div className="font-mono tabular-nums font-semibold text-[var(--eiq-ink)] mt-0.5">
                {canonicalDeadline?.countdownLabel ||
                  (deadlineStatus.kind === 'confirmed' &&
                  deadlineStatus.daysRemaining !== null
                    ? `${deadlineStatus.daysRemaining} day(s) remaining`
                    : deadlineStatus.kind === 'tentative'
                    ? 'Not confirmed (Estimated)'
                    : deadlineStatus.kind === 'rolling'
                    ? 'Reviewed on rolling basis'
                    : deadlineStatus.kind === 'unknown'
                    ? 'Unconfirmed, check notice'
                    : 'Window closed')}
              </div>
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Deadline State &amp; Source Check
              </div>
              <div className="font-semibold text-[var(--eiq-ink)] mt-0.5">
                {canonicalDeadline?.stateBadgeLabel || opp.deadlineType}
              </div>
              <div className="text-[11px] font-mono text-[var(--eiq-muted)] mt-0.5">
                Checked: {opp.lastChecked || 'Unverified'}
              </div>
            </div>
          </div>

          {canonicalDeadline?.isExtended &&
            canonicalDeadline.previousDeadlineDateKey && (
              <div
                className="text-[11px] text-[var(--color-success)] bg-[var(--color-success-bg)] border border-[var(--color-success-border)] rounded-xl px-3 py-2 flex items-center gap-2"
                data-testid="detail-deadline-extended-banner"
              >
                <CheckCircle2
                  className="w-3.5 h-3.5 shrink-0 text-[var(--color-success)]"
                  aria-hidden="true"
                />
                <span>
                  Deadline extended from{' '}
                  {canonicalDeadline.previousDeadlineDateKey} to{' '}
                  {canonicalDeadline.istDisplayLabel}. Obsolete reminder offsets
                  are automatically superseded.
                </span>
              </div>
            )}

          {deadlineStatus.warningBanner && (
            <div className="text-[11px] text-[var(--color-warning-text)] bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] rounded-xl px-3 py-2 flex items-center gap-2">
              <AlertTriangle
                className="w-3.5 h-3.5 shrink-0 text-[var(--color-warning-text)]"
                aria-hidden="true"
              />
              <span>{deadlineStatus.warningBanner}</span>
            </div>
          )}

          {/* Selectable Personalized Reminder Offsets */}
          {canonicalDeadline &&
            canonicalDeadline.state !== 'expired' &&
            canonicalDeadline.state !== 'rolling' &&
            canonicalDeadline.state !== 'unknown' &&
            onToggleScheduledReminderOffset && (
              <div
                className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5 space-y-2.5"
                data-testid="detail-reminder-offsets-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--eiq-ink)]">
                    <Bell
                      className="w-3.5 h-3.5 text-[var(--eiq-primary)]"
                      aria-hidden="true"
                    />
                    <span>Personalized Deadline Reminder Schedule</span>
                  </div>
                  <span className="text-[11px] text-[var(--eiq-muted)]">
                    Selectable defaults · Never sends expired alerts
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { key: '14d', label: '14 days before' },
                      { key: '7d', label: '7 days before' },
                      { key: '3d', label: '3 days before' },
                      { key: '1d', label: '1 day before' },
                      { key: '0d', label: 'Deadline day' },
                    ] as Array<{
                      key: Exclude<ReminderOffsetKey, 'custom'>;
                      label: string;
                    }>
                  ).map((item) => {
                    const activeSched = scheduledReminders.find(
                      (r) =>
                        r.opportunityId === opp.id &&
                        r.offsetKey === item.key &&
                        r.status !== 'superseded_by_deadline_change' &&
                        r.status !== 'dismissed' &&
                        r.status !== 'cancelled_stage_terminal'
                    );
                    const isEnabled = Boolean(activeSched?.enabled);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={isEnabled}
                        onClick={() =>
                          onToggleScheduledReminderOffset(opp, item.key)
                        }
                        data-testid={`detail-reminder-offset-${item.key}`}
                        className={`px-3 py-1.5 min-h-[44px] sm:min-h-[34px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          isEnabled
                            ? 'bg-[var(--eiq-soft)] border-[var(--eiq-primary)] text-[var(--eiq-primary)]'
                            : 'bg-[var(--eiq-canvas)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                        }`}
                      >
                        {isEnabled ? `✓ ${item.label}` : `+ ${item.label}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
        </section>

        {/* =========================================================
            SECTION 4 & 6 - ELIGIBILITY SUMMARY & BREAKDOWN TABLE
           ========================================================= */}
        <section
          aria-label="Eligibility assessment and requirement breakdown"
          className="border border-[var(--eiq-border)] rounded-2xl p-4 sm:p-5 space-y-4 bg-[var(--eiq-canvas)]"
          data-testid="detail-eligibility-section"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)] flex items-center gap-2">
                <UserCheck
                  className="w-4 h-4 text-[var(--eiq-primary)]"
                  aria-hidden="true"
                />
                <span>Eligibility Assessment &amp; Requirement Breakdown</span>
              </h3>
              <p className="text-[var(--eiq-muted)] mt-0.5">
                {eligibilityBreakdown.plainSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {eligibilityBreakdown.passportState && (
                <span
                  data-testid="detail-passport-state-badge"
                  className={`px-3 py-1.5 rounded-lg border font-bold text-xs ${
                    eligibilityBreakdown.passportState === 'Likely eligible'
                      ? 'bg-[var(--color-success-bg)] border-[var(--color-success-border)] text-[var(--color-success)]'
                      : eligibilityBreakdown.passportState === 'Potential mismatch'
                      ? 'bg-[var(--color-error-bg)] border-[var(--color-error-border)] text-[var(--color-error)]'
                      : eligibilityBreakdown.passportState === 'Not evaluated'
                      ? 'bg-[var(--eiq-soft-alt)] border-[var(--eiq-border)] text-[var(--eiq-muted)]'
                      : 'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)] text-[var(--color-warning-text)]'
                  }`}
                >
                  {eligibilityBreakdown.passportState}
                </span>
              )}
              <div
                className={`px-3 py-1.5 rounded-lg border font-bold text-xs ${
                  eligibilityBreakdown.overallStatus === 'Eligible'
                    ? 'bg-[var(--color-success-bg)] border-[var(--color-success-border)] text-[var(--color-success)]'
                    : eligibilityBreakdown.overallStatus === 'Not eligible'
                    ? 'bg-[var(--color-error-bg)] border-[var(--color-error-border)] text-[var(--color-error)]'
                    : 'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)] text-[var(--color-warning-text)]'
                }`}
              >
                {eligibilityBreakdown.plainHeading}
              </div>
            </div>
          </div>

          {/* Concise Truthful Eligibility Summary Bullets */}
          {eligibilityBreakdown.conciseSummaryBullets &&
            eligibilityBreakdown.conciseSummaryBullets.length > 0 && (
              <div
                className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5 space-y-2"
                data-testid="detail-concise-eligibility-summary"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--eiq-primary)]">
                    Eligibility Passport Snapshot
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToPassport('education');
                    }}
                    className="text-[11px] font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>View or Edit Passport</span>
                    <ChevronRight className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {eligibilityBreakdown.conciseSummaryBullets.map((bullet) => (
                    <li
                      key={bullet.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--eiq-ink)]"
                    >
                      <div className="flex items-start gap-2">
                        <span className="text-[var(--eiq-primary)] font-bold mt-0.5" aria-hidden="true">•</span>
                        <span>{bullet.text}</span>
                      </div>
                      {bullet.actionLabel && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetSection =
                              bullet.fieldKey === 'skills' ||
                              bullet.fieldKey === 'qualifiedExams' ||
                              bullet.fieldKey === 'experienceMonths'
                                ? 'skills'
                                : 'education';
                            onClose();
                            onNavigateToPassport(targetSection);
                          }}
                          className="text-[11px] font-semibold text-[var(--eiq-primary)] hover:underline underline-offset-2 cursor-pointer"
                        >
                          {bullet.actionLabel} →
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

          {eligibilityBreakdown.isProfileIncomplete && (
            <div className="bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[var(--color-warning-text)]">
                  Missing Opportunity Passport details:{' '}
                  {eligibilityBreakdown.missingProfileFields.join(', ')}
                </div>
                <p className="text-[11px] text-[var(--eiq-muted)] mt-0.5">
                  You can still read all requirements and apply below. Complete
                  your Passport to unlock exact requirement matching.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onClose();
                  onNavigateToPassport('education');
                }}
              >
                Update Opportunity Passport
              </Button>
            </div>
          )}

          {/* Mobile Stacked Eligibility Cards (< sm) */}
          <div className="sm:hidden space-y-2.5">
            {eligibilityBreakdown.rows.map((row) => (
              <div
                key={row.id}
                className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-3.5 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--eiq-ink)]">
                    {row.requirementLabel}
                  </span>
                  {renderOutcomeBadge(row.outcome, row.outcomeLabel)}
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] text-[var(--eiq-muted)]">Required</div>
                  <div className="text-[var(--eiq-ink)]">{row.opportunityRequirementText}</div>
                  {row.explanation && (
                    <div className="text-[11px] text-[var(--eiq-muted)]">{row.explanation}</div>
                  )}
                </div>
                <div className="space-y-1 pt-1.5 border-t border-[var(--eiq-border)]">
                  <div className="text-[11px] text-[var(--eiq-muted)]">Your Profile</div>
                  <div className="text-[var(--eiq-ink)]">{row.userProfileText}</div>
                  {row.missingProfileAction && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetSection =
                          row.missingProfileAction?.fieldKey === 'skills' ||
                          row.missingProfileAction?.fieldKey === 'qualifiedExams' ||
                          row.missingProfileAction?.fieldKey === 'experienceMonths'
                            ? 'skills'
                            : 'education';
                        onClose();
                        onNavigateToPassport(targetSection);
                      }}
                      className="min-h-[38px] inline-flex items-center gap-1 text-xs font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
                    >
                      <span>{row.missingProfileAction.label}</span>
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="space-y-0.5 pt-1.5 border-t border-[var(--eiq-border)] text-[11px]">
                  <div className="font-medium text-[var(--eiq-ink)]">{row.evidenceBasis}</div>
                  {row.evidenceExcerpt && (
                    <div className="text-[var(--eiq-muted)]">{row.evidenceExcerpt}</div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="hidden sm:block overflow-x-auto border border-[var(--eiq-border)] rounded-xl bg-[var(--eiq-surface)]">
            <table className="w-full text-left border-collapse">
              <caption className="sr-only">
                Eligibility criteria breakdown against your profile
              </caption>
              <thead>
                <tr className="bg-[var(--eiq-soft-alt)] border-b border-[var(--eiq-border)] text-[11px] font-semibold text-[var(--eiq-muted)]">
                  <th scope="col" className="py-2.5 px-3">Requirement</th>
                  <th scope="col" className="py-2.5 px-3">Opportunity Requirement</th>
                  <th scope="col" className="py-2.5 px-3">Your Profile</th>
                  <th scope="col" className="py-2.5 px-3">Result</th>
                  <th scope="col" className="py-2.5 px-3">Evidence Basis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--eiq-border)] text-xs">
                {eligibilityBreakdown.rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--eiq-soft-alt)]/60">
                    <td className="py-3 px-3 align-top font-semibold text-[var(--eiq-ink)]">
                      {row.requirementLabel}
                    </td>
                    <td className="py-3 px-3 align-top text-[var(--eiq-ink)]">
                      <div>{row.opportunityRequirementText}</div>
                      <div className="text-[11px] text-[var(--eiq-muted)] mt-0.5">
                        {row.explanation}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top text-[var(--eiq-ink)]">
                      <div>{row.userProfileText}</div>
                      {row.missingProfileAction && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetSection =
                              row.missingProfileAction?.fieldKey === 'skills' ||
                              row.missingProfileAction?.fieldKey === 'qualifiedExams' ||
                              row.missingProfileAction?.fieldKey === 'experienceMonths'
                                ? 'skills'
                                : 'education';
                            onClose();
                            onNavigateToPassport(targetSection);
                          }}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
                        >
                          <span>{row.missingProfileAction.label}</span>
                          <ChevronRight
                            className="w-3 h-3"
                            aria-hidden="true"
                          />
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      {renderOutcomeBadge(row.outcome, row.outcomeLabel)}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="font-medium text-[var(--eiq-ink)]">
                        {row.evidenceBasis}
                      </div>
                      <div className="text-[11px] text-[var(--eiq-muted)] mt-0.5">
                        {row.evidenceExcerpt}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* EXPLAINABLE REQUIREMENT-BY-REQUIREMENT EVALUATION & RELEVANCE SUMMARY */}
          {eligibilityBreakdown.explainableEvaluations &&
            eligibilityBreakdown.explainableEvaluations.length > 0 && (
              <div
                className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5 space-y-3"
                data-testid="detail-prompt24-explainable-table"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[var(--eiq-ink)]">
                    Rule-by-Rule Hard Eligibility &amp; Relevance Audit
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    {eligibilityBreakdown.canonicalOutcome && (
                      <span className="font-mono px-2 py-0.5 rounded bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-[var(--eiq-blue)]">
                        Outcome: {eligibilityBreakdown.canonicalOutcome}
                      </span>
                    )}
                    {eligibilityBreakdown.relevanceBand && (
                      <span className="font-mono px-2 py-0.5 rounded bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-[var(--eiq-primary)]">
                        Fit: {eligibilityBreakdown.relevanceBand} ({eligibilityBreakdown.relevanceScore ?? 0}/100)
                      </span>
                    )}
                  </div>
                </div>

                {eligibilityBreakdown.matchingReasons &&
                  eligibilityBreakdown.matchingReasons.length > 0 && (
                    <div className="text-xs text-[var(--color-success)] space-y-1">
                      {eligibilityBreakdown.matchingReasons
                        .slice(0, 3)
                        .map((reason, idx) => (
                          <div key={idx} className="flex items-start gap-1.5">
                            <span aria-hidden="true">✓</span>
                            <span>{reason}</span>
                          </div>
                        ))}
                    </div>
                  )}

                {eligibilityBreakdown.mismatchReasons &&
                  eligibilityBreakdown.mismatchReasons.length > 0 && (
                    <div className="text-xs text-[var(--color-error)] space-y-1">
                      {eligibilityBreakdown.mismatchReasons.map((reason, idx) => (
                        <div key={idx} className="flex items-start gap-1.5">
                          <span aria-hidden="true">✕</span>
                          <span>{reason}</span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* Mobile Stacked Cards for Rule Audit (< sm) */}
                <div className="sm:hidden space-y-2">
                  {eligibilityBreakdown.explainableEvaluations.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--eiq-ink)]">
                          {ev.requirement}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-bold ${
                            ev.result === 'Pass'
                              ? 'text-[var(--color-success)]'
                              : ev.result === 'Fail'
                              ? 'text-[var(--color-error)]'
                              : ev.result === 'Unknown'
                              ? 'text-[var(--color-warning-text)]'
                              : 'text-[var(--eiq-muted)]'
                          }`}
                        >
                          {ev.result}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--eiq-muted)]">
                        {ev.importance === 'mandatory' ? 'Mandatory rule' : 'Preferred rule'}
                      </div>
                      <div className="grid grid-cols-1 gap-1 text-[11px] pt-1 border-t border-[var(--eiq-border)]">
                        <div>
                          <span className="text-[var(--eiq-muted)]">Yours: </span>
                          <span className="text-[var(--eiq-ink)]">{ev.studentValue}</span>
                        </div>
                        <div>
                          <span className="text-[var(--eiq-muted)]">Required: </span>
                          <span className="text-[var(--eiq-muted)]">{ev.requiredValue}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden sm:block overflow-x-auto border border-[var(--eiq-border)] rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <caption className="sr-only">
                      Rule-by-rule explainable eligibility evaluation
                    </caption>
                    <thead>
                      <tr className="bg-[var(--eiq-soft-alt)] border-b border-[var(--eiq-border)] text-[11px] text-[var(--eiq-muted)]">
                        <th scope="col" className="py-2 px-2.5">Requirement</th>
                        <th scope="col" className="py-2 px-2.5">Rule Type</th>
                        <th scope="col" className="py-2 px-2.5">Your Value</th>
                        <th scope="col" className="py-2 px-2.5">Required Value</th>
                        <th scope="col" className="py-2 px-2.5">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--eiq-border)]">
                      {eligibilityBreakdown.explainableEvaluations.map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2 px-2.5 font-medium text-[var(--eiq-ink)]">
                            {ev.requirement}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[11px] text-[var(--eiq-muted)]">
                            {ev.importance === 'mandatory'
                              ? 'Mandatory'
                              : 'Preferred'}
                          </td>
                          <td className="py-2 px-2.5 text-[var(--eiq-ink)]">
                            {ev.studentValue}
                          </td>
                          <td className="py-2 px-2.5 text-[var(--eiq-muted)]">
                            {ev.requiredValue}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[11px]">
                            <span
                              className={
                                ev.result === 'Pass'
                                  ? 'text-[var(--color-success)]'
                                  : ev.result === 'Fail'
                                  ? 'text-[var(--color-error)]'
                                  : ev.result === 'Unknown'
                                  ? 'text-[var(--color-warning-text)]'
                                  : 'text-[var(--eiq-muted)]'
                              }
                            >
                              {ev.result}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

          <p className="text-[11px] text-[var(--eiq-muted)]">
            {eligibilityBreakdown.disclaimer}
          </p>
        </section>

        {/* =========================================================
            SECTION 5 - BENEFITS & OPPORTUNITY OVERVIEW
           ========================================================= */}
        <section
          aria-label="Benefits and opportunity overview"
          className="border border-[var(--eiq-border)] rounded-2xl p-4 sm:p-5 space-y-4 bg-[var(--eiq-canvas)]"
        >
          <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--eiq-primary)]" aria-hidden="true" />
            <span>Benefits &amp; Opportunity Overview</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5">
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Monetary Compensation / Grant / Prize
              </div>
              <div className="font-mono tabular-nums font-bold text-[var(--eiq-ink)] text-sm mt-1">
                {benefitsOverview.monetaryHeadline}
              </div>
              <div className="text-[11px] text-[var(--eiq-muted)] mt-0.5">
                {benefitsOverview.compensationTypeLabel}
              </div>
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5">
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Work Mode &amp; Location
              </div>
              <div className="font-bold text-[var(--eiq-ink)] text-sm mt-1">
                {opp.workMode} · {opp.location}
              </div>
              <div className="text-[11px] text-[var(--eiq-muted)] mt-0.5">
                Role / Program Type: {opp.classification}
              </div>
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5">
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Career &amp; Academic Value
              </div>
              <div className="font-bold text-[var(--eiq-ink)] text-sm mt-1">
                {opp.ppoAvailable
                  ? 'PPO / Full-Time Conversion Pathway'
                  : opp.firstYearFriendly
                  ? 'Early-Undergraduate Foundation'
                  : `Verified ${opp.category} Credential`}
              </div>
              <div className="text-[11px] text-[var(--eiq-muted)] mt-0.5">
                Host: {opp.organization}
              </div>
            </div>
          </div>

          {benefitsOverview.nonMonetaryHighlights.length > 0 && (
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5">
              <div className="font-semibold text-[var(--eiq-ink)] mb-1.5">
                Non-Monetary &amp; Career Highlights
              </div>
              <ul className="space-y-1 text-[var(--eiq-muted)]">
                {benefitsOverview.nonMonetaryHighlights.map((item, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-[var(--color-success)] shrink-0"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* =========================================================
            SECTION 7 - APPLICATION PROCESS & SELECTION STAGES
           ========================================================= */}
        <section
          aria-label="Application process and selection stages"
          className="border border-[var(--eiq-border)] rounded-2xl p-4 sm:p-5 space-y-3 bg-[var(--eiq-canvas)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--eiq-blue)]" aria-hidden="true" />
              <span>Application Process &amp; Selection Stages</span>
            </h3>
            <span className="text-[11px] font-medium text-[var(--eiq-muted)]">
              {applicationSteps.isSourceSpecific
                ? `Published process from ${opp.sourceName}`
                : 'General preparation workflow (Detailed stages not specified in source)'}
            </span>
          </div>

          <ol className="space-y-2.5">
            {applicationSteps.steps.map((step) => (
              <li
                key={step.stepNumber}
                className="flex items-start gap-3 bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3"
              >
                <span className="w-6 h-6 rounded-full bg-[var(--eiq-action)] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {step.stepNumber}
                </span>
                <div>
                  <div className="font-semibold text-[var(--eiq-ink)]">
                    {step.title}
                  </div>
                  <p className="text-[var(--eiq-muted)] mt-0.5">{step.description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* =========================================================
            SECTION 8 - INTERACTIVE DOCUMENT READINESS CHECKLIST
           ========================================================= */}
        <section
          aria-label="Document readiness checklist"
          className="border border-[var(--eiq-border)] rounded-2xl p-4 sm:p-5 space-y-4 bg-[var(--eiq-canvas)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)] flex items-center gap-2">
                <ListChecks
                  className="w-4 h-4 text-[var(--eiq-primary)]"
                  aria-hidden="true"
                />
                <span>Document &amp; Requirement Readiness Checklist</span>
              </h3>
              <p className="text-[11px] text-[var(--eiq-muted)] mt-0.5">
                Track your document preparation locally before opening the
                external portal. No file uploads required.
              </p>
            </div>

            {documentChecklist.isSupportedBySource && (
              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums font-semibold text-[var(--eiq-ink)]">
                  {readyDocsCount} / {documentChecklist.items.length} Ready
                </span>
                <button
                  type="button"
                  onClick={() => {
                    resetOpportunityChecklist(opp.id);
                    setChecklistRevision((r) => r + 1);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] cursor-pointer min-h-[36px] px-2 rounded-lg hover:bg-[var(--eiq-soft-alt)]"
                  title="Reset checklist status for this opportunity"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>
            )}
          </div>

          {!documentChecklist.isSupportedBySource ? (
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-4 text-[var(--eiq-muted)]">
              Specific document requirements are not itemized in the structured
              source record. Keep a current 1-page PDF resume and academic
              transcript ready, and verify exact annexures on the official
              notification.
            </div>
          ) : (
            <div className="space-y-3">
              {documentChecklist.items.map((item) => (
                <div
                  key={item.id}
                  className={`border rounded-xl p-3.5 transition-colors ${
                    item.status === 'ready'
                      ? 'bg-[var(--color-success-bg)] border-[var(--color-success-border)]'
                      : item.status === 'in_progress'
                      ? 'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)]'
                      : 'bg-[var(--eiq-surface)] border-[var(--eiq-border)]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[var(--eiq-ink)]">
                          {item.name}
                        </span>
                        <span className="text-[11px] font-semibold text-[var(--eiq-primary)] bg-[var(--eiq-soft)] border border-[var(--eiq-border)] px-2 py-0.5 rounded">
                          {item.requirementLevel}
                        </span>
                        <span className="text-[11px] text-[var(--eiq-muted)]">
                          ({item.evidenceSource})
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--eiq-muted)]">
                        {item.preparationGuidance}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {(
                        [
                          'not_started',
                          'in_progress',
                          'ready',
                          'not_applicable',
                        ] as DocumentReadinessStatus[]
                      ).map((st) => {
                        const active = item.status === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              handleChecklistStatusChange(item.id, st)
                            }
                            className={`px-2.5 py-1.5 min-h-[38px] sm:min-h-[32px] rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? st === 'ready'
                                  ? 'bg-[var(--eiq-action)] text-white'
                                  : st === 'in_progress'
                                  ? 'bg-[var(--color-warning-accent)] text-[#18152C]'
                                  : 'bg-[var(--eiq-primary)] text-white'
                                : 'bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                            }`}
                          >
                            {READINESS_STATUS_LABELS[st]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2.5 border-t border-[var(--eiq-border)] flex items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Personal note for ${item.name}`}
                      placeholder={`Add personal note for ${item.name} (e.g., "Requested from HoD on Monday" or Drive link)...`}
                      value={item.personalNote}
                      onChange={(e) =>
                        handleChecklistNoteChange(item.id, e.target.value)
                      }
                      className="w-full text-xs sm:text-[11px] bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-lg px-2.5 py-2 text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)] focus:outline-none focus:border-[var(--eiq-primary)]"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* =========================================================
            SECTION 9 - OFFICIAL SOURCE & VERIFICATION PANEL
           ========================================================= */}
        <section
          aria-label="Official source and verification provenance"
          className="border border-[var(--eiq-border)] rounded-2xl p-4 sm:p-5 space-y-3.5 bg-[var(--eiq-canvas)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)] flex items-center gap-2">
              <ShieldCheck
                className="w-4 h-4 text-[var(--eiq-primary)]"
                aria-hidden="true"
              />
              <span>Source Provenance &amp; Verification Record</span>
            </h3>
            <span
              className={`font-semibold px-2.5 py-1 rounded-lg border text-[11px] ${
                trustSummary.trustTone === 'emerald'
                  ? 'bg-[var(--eiq-soft)] border-[var(--eiq-primary)]/40 text-[var(--eiq-primary)]'
                  : trustSummary.trustTone === 'teal'
                  ? 'bg-[var(--color-success-bg)] border-[var(--color-success-border)] text-[var(--color-success)]'
                  : trustSummary.trustTone === 'amber'
                  ? 'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)] text-[var(--color-warning-text)]'
                  : 'bg-[var(--eiq-soft-alt)] border-[var(--eiq-border)] text-[var(--eiq-muted)]'
              }`}
            >
              {trustSummary.plainTrustLabel}
            </span>
          </div>

          <p className="text-[var(--eiq-muted)]">{trustSummary.trustExplanation}</p>

          {trustSummary.trustIndicators && trustSummary.trustIndicators.length > 0 && (
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5 space-y-2">
              <div className="text-[11px] font-semibold text-[var(--eiq-ink)] uppercase tracking-wider">
                Verification &amp; Trust Signals
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {trustSummary.trustIndicators.map((ind) => (
                  <div
                    key={ind.slug}
                    className="flex items-start gap-2 text-xs border-l-2 pl-2.5 py-0.5 border-[var(--eiq-border-strong)]"
                  >
                    <div className="space-y-0.5">
                      <div
                        className={`font-semibold ${
                          ind.tone === 'emerald'
                            ? 'text-[var(--eiq-primary)]'
                            : ind.tone === 'teal'
                              ? 'text-[var(--color-success)]'
                              : ind.tone === 'amber'
                                ? 'text-[var(--color-warning-text)]'
                                : 'text-[var(--eiq-ink)]'
                        }`}
                      >
                        {ind.label}
                      </div>
                      <div className="text-[11px] text-[var(--eiq-muted)] leading-snug">
                        {ind.meaning}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Source Organization
              </div>
              <div className="font-semibold text-[var(--eiq-ink)] mt-0.5">
                {trustSummary.sourceOrganization}
              </div>
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--eiq-muted)]">
                Source Classification
              </div>
              <div className="font-semibold text-[var(--eiq-ink)] mt-0.5">
                {trustSummary.sourceClassification}
              </div>
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--eiq-muted)]">Last Checked</div>
              <div className="font-mono tabular-nums font-semibold text-[var(--eiq-ink)] mt-0.5">
                {trustSummary.lastCheckedLabel}
              </div>
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="text-[11px] text-[var(--eiq-muted)]">Last Verified</div>
              <div className="font-mono tabular-nums font-semibold text-[var(--eiq-ink)] mt-0.5">
                {trustSummary.lastVerifiedLabel}
              </div>
            </div>
          </div>

          <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--eiq-muted)]">
                Official Application URL:
              </span>
              <span className="font-mono text-[11px] text-[var(--eiq-blue)] break-all">
                {trustSummary.officialApplicationUrl || 'Not available'}
              </span>
            </div>
            {trustSummary.urlsAreDistinct && trustSummary.officialDetailUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--eiq-border)]">
                <span className="text-[11px] font-semibold text-[var(--eiq-muted)]">
                  Official Notification / Circular URL:
                </span>
                <span className="font-mono text-[11px] text-[var(--eiq-blue)] break-all">
                  {trustSummary.officialDetailUrl}
                </span>
              </div>
            )}
          </div>

          {trustSummary.uncertainFields.length > 0 && (
            <div className="bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] rounded-xl p-3 space-y-1">
              <div className="font-semibold text-[var(--color-warning-text)] flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  Fields Requiring Direct Confirmation on Official Portal
                </span>
              </div>
              <ul className="list-disc list-inside text-[11px] text-[var(--eiq-muted)] space-y-0.5">
                {trustSummary.uncertainFields.map((uf, i) => (
                  <li key={i}>{uf}</li>
                ))}
              </ul>
            </div>
          )}

          {trustSummary.alternateSources.length > 0 && (
            <div className="text-[11px] text-[var(--eiq-muted)]">
              <span className="font-semibold text-[var(--eiq-ink)]">
                Corroborating / Alternate Sources Preserved:{' '}
              </span>
              {trustSummary.alternateSources
                .map((alt) => `${alt.sourceName} (${alt.sourceType})`)
                .join(' · ')}
            </div>
          )}

          <div className="text-[11px] text-[var(--eiq-muted)]">
            All trademarks and program names belong to their respective owners.
            Listing or monitoring a source does not imply official partnership
            or endorsement.
          </div>
        </section>

        {/* =========================================================
            SECTION 12 - RECURRING PROGRAM WATCH
           ========================================================= */}
        {matchedRecurringProgram && (
          <section
            aria-label="Annual program watch and preparation checklist"
            className="border border-[var(--eiq-border)] rounded-2xl p-4 sm:p-5 bg-[var(--eiq-canvas)] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-[var(--eiq-primary)] uppercase tracking-wider">
                  Annual Recurring Flagship Cycle
                </div>
                <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)] mt-0.5">
                  {matchedRecurringProgram.name} ·{' '}
                  {matchedRecurringProgram.organization}
                </h3>
                <p className="text-[11px] text-[var(--eiq-muted)]">
                  Typical Application Window:{' '}
                  <span className="font-mono font-semibold text-[var(--eiq-blue)]">
                    {matchedRecurringProgram.typicalWindow}
                  </span>{' '}
                  · Target Cohort:{' '}
                  {matchedRecurringProgram.targetStages.join(', ')}
                </p>
              </div>

              {onToggleFollowProgram && (
                <Button
                  variant={
                    profile.followedPrograms.includes(
                      matchedRecurringProgram.id
                    )
                      ? 'primary'
                      : 'secondary'
                  }
                  size="sm"
                  onClick={() =>
                    onToggleFollowProgram(matchedRecurringProgram.id)
                  }
                  iconLeft={
                    <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  }
                >
                  {profile.followedPrograms.includes(matchedRecurringProgram.id)
                    ? 'Following Annual Cycle'
                    : 'Follow Program for Cycle Alerts'}
                </Button>
              )}
            </div>

            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3">
              <div className="font-semibold text-[var(--eiq-ink)] mb-1.5">
                Recommended Advance Preparation Checklist
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[var(--eiq-muted)]">
                {matchedRecurringProgram.preparationChecklist.map(
                  (prepItem, idx) => (
                    <li
                      key={idx}
                      className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-lg p-2 flex items-start gap-1.5"
                    >
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-[var(--color-success)] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{prepItem}</span>
                    </li>
                  )
                )}
              </ul>
            </div>
          </section>
        )}

        {/* =========================================================
            SECTION 10 - SIMILAR & RELATED OPPORTUNITIES
           ========================================================= */}
        <section
          aria-label="Similar and related opportunities"
          className="border-t border-[var(--eiq-border)] pt-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)]">
                Similar &amp; Related Verified Opportunities
              </h3>
              <p className="text-[11px] text-[var(--eiq-muted)]">
                Ranked by shared category, required skills, cohort eligibility,
                and active deadlines.
              </p>
            </div>
          </div>

          {relatedResult.items.length === 0 ? (
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-4 space-y-2.5">
              <div className="font-semibold text-[var(--eiq-ink)]">
                No close active matches in this exact niche right now
              </div>
              <p className="text-[11px] text-[var(--eiq-muted)]">
                Explore related verified categories in Opportunity Radar:
              </p>
              <div className="flex flex-wrap gap-2">
                {relatedResult.fallbackCategories.map((cat) => (
                  <Button
                    key={cat}
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      onClose();
                      if (onExploreCategory) onExploreCategory(cat);
                    }}
                  >
                    Explore {cat}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {relatedResult.items.map((rel) => (
                <div key={rel.opp.id} className="space-y-1.5">
                  {rel.similarityReasons.length > 0 && (
                    <div className="text-[11px] font-medium text-[var(--eiq-primary)] px-1">
                      Why related: {rel.similarityReasons.join(' · ')}
                    </div>
                  )}
                  <OpportunityCard
                    opportunity={rel.opp}
                    eligibility={rel.eligibility}
                    savedStage={rel.savedRecord?.stage}
                    onInspect={(id) => onSelectOpportunity(id)}
                    onSaveToggle={(_, stage) => {
                      if (stage === 'Remove') {
                        onRemoveApplication(rel.opp.id);
                      } else {
                        onSaveOrUpdateApplication(rel.opp, stage);
                      }
                    }}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* =========================================================
            SECTION 11 - REPORT AN ISSUE FOOTER
           ========================================================= */}
        <section
          aria-label="Report an issue with this opportunity"
          className="pt-4 border-t border-[var(--eiq-border)] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="text-[11px] text-[var(--eiq-muted)]">
            Spot a broken official URL, extended deadline, or suspicious fee
            request? Flag it for immediate verification review.
          </div>
          <Button
            variant="ghost"
            size="md"
            onClick={() => {
              onClose();
              onReportOpportunity(opp);
            }}
            className="text-[var(--color-error)] hover:bg-[var(--color-error-bg)] hover:text-[var(--color-error)]"
            iconLeft={<Flag className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            Report Broken Link, Wrong Deadline, or Scam
          </Button>
        </section>
      </div>
    </AccessibleModal>
  );
}

export { OpportunityDetailDrawer };
