'use client';

import brief from '@/components/OpportunityBrief.module.css';
import { OpportunityFacts } from '@/components/OpportunityFacts';
import OpportunityBadge from '@/components/ui/OpportunityBadge';
import React, { useState, useMemo, useId } from 'react';
import Link from 'next/link';
import {
  ExternalLink,
  CheckCircle2,
  AlertTriangle,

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

  EmptyStateCard,
  InlineAlert,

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
  const readyDocsCount = documentChecklist.items.filter(
    (d) => d.status === 'ready' || d.status === 'not_applicable'
  ).length;


const outcome = eligibilityBreakdown.canonicalOutcome ?? 'not_evaluated';
const verdict = {
 eligible:'Likely eligible', potential_mismatch:'Potential mismatch',
 more_information_needed:'Needs confirmation', not_evaluated:'Not evaluated'
}[outcome];
const rules = [...(eligibilityBreakdown.explainableEvaluations ?? [])];
const priority = (result:string) => result === 'Fail' ? 0 : result === 'Unknown' ? 1 : 2;
rules.sort((a,b)=>priority(a.result)-priority(b.result));
const blocker = rules.find(rule=>rule.result==='Fail' && rule.importance==='mandatory');
const reason = outcome==='potential_mismatch'
 ? (blocker ? blocker.requirement+' requires '+blocker.requiredValue+'. Your Passport shows '+blocker.studentValue+'.' : eligibilityBreakdown.mismatchReasons?.[0])
 : outcome==='eligible' ? 'You meet the listed requirements. The organizer makes the final decision.'
 : outcome==='not_evaluated' && eligibilityBreakdown.isProfileIncomplete ? 'Complete your education details to check your eligibility.' : eligibilityBreakdown.missingInformationReasons?.[0];
  return (
    <AccessibleModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass={isExpandedWidth ? 'max-w-6xl' : 'max-w-4xl'}
      title={opp.title}
      headerKicker={
        <div data-listing={opp.category} className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--eiq-muted)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <OpportunityBadge category={opp.category} />
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[var(--eiq-ink)]">
              {opp.organization}
            </span>
          </div>
        </div>
      }
    >

<div className={brief.stack} key={opp.id}>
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
            message={`${trustSummary.materialChangeNotice.summary} (Detected: ${trustSummary.materialChangeNotice.detectedAt.split("T")[0]})`}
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


<section className={brief.hero}>
<span data-testid="detail-passport-state-badge" className={brief.status} data-state={outcome}><UserCheck size={16}/>{verdict}</span>
<p>{reason || eligibilityBreakdown.plainSummary}</p>
<OpportunityFacts deadline={canonicalDeadline?.istDisplayLabel || deadlineStatus.deadlineDateLabel} reward={benefitsOverview.monetaryHeadline} opportunity={opp}/>
          {!deadlineStatus.isExpiredOrClosed && deadlineStatus.warningBanner && (
            <div className="text-[11px] text-[var(--color-warning-text)] bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] rounded-xl px-3 py-2 flex items-center gap-2">
              <AlertTriangle
                className="w-3.5 h-3.5 shrink-0 text-[var(--color-warning-text)]"
                aria-hidden="true"
              />
              <span>{deadlineStatus.warningBanner}</span>
            </div>
          )}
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

<details className={brief.fold} data-testid="detail-eligibility-section">
<summary><UserCheck/>Eligibility checks{outcome!=='not_evaluated' && rules.length>0 && <small>{rules.length} {rules.length===1?'rule':'rules'}</small>}</summary>
<div>
{outcome==='not_evaluated' || !rules.length ? <>
{[['Stage',opp.eligibleStages.join(', ')],['Degree',opp.eligibleDegrees?.join(', ')],['Batch',opp.eligibleBatches?.join(', ')],['Exam',opp.requiredExam],['Skills',opp.requiredSkills?.join(', ')]].map(([label,value])=>value && value!=='None' && <p key={label}><strong>{label}</strong> · {value}</p>)}
<p>Confirm requirements in the official notice.</p>
</> : rules.map(ev=><div className={brief.row} key={ev.id}>
<strong>{ev.requirement} {ev.importance !== 'mandatory' && '· Preferred'}</strong>
<b data-result={ev.result}>{ev.result}</b>
<p>Required · {ev.requiredValue}</p><p>Yours · {ev.studentValue}</p>
</div>)}
{eligibilityBreakdown.rows.filter(row=>row.missingProfileAction && eligibilityBreakdown.isProfileIncomplete).slice(0,1).map(row=><React.Fragment key={row.id}>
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
                      <span>Update Passport</span>
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}

</React.Fragment>)}
<p className="text-xs">{eligibilityBreakdown.disclaimer}</p>
</div></details>
<details className={brief.fold}><summary><Sparkles/>About &amp; benefits</summary>
<div><p>{opp.summary}</p>
          {benefitsOverview.nonMonetaryHighlights.length > 0 && (
            <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl p-3.5">
              <div className="font-semibold text-[var(--eiq-ink)] mb-1.5">
                Highlights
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

</div></details>
<details className={brief.fold}><summary><FileText/>How to apply
{documentChecklist.isSupportedBySource && <small>{readyDocsCount}/{documentChecklist.items.length} ready</small>}</summary>
<div>
<strong>{applicationSteps.isSourceSpecific ? 'Application steps' : 'Suggested steps'}</strong>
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-[var(--eiq-ink)] flex items-center gap-2">
                <ListChecks
                  className="w-4 h-4 text-[var(--eiq-primary)]"
                  aria-hidden="true"
                />
                <span>Documents</span>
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

Check the official notice for the documents you need.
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

</div></details>
<details className={brief.fold}><summary><Clock/>Dates &amp; reminders<small>{canonicalDeadline?.countdownLabel}</small></summary>
<div><p>Applications open · {deadlineStatus.openingDateLabel}</p>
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

</div></details>
<details className={brief.fold}><summary><ShieldCheck/>Source<small>{trustSummary.plainTrustLabel}</small></summary>
<div><strong>{trustSummary.sourceOrganization} · {primaryAction.externalDomain || opp.sourceName}</strong>
<p>Last checked · {trustSummary.lastCheckedLabel.split('T')[0]}</p>
<p>{trustSummary.trustExplanation}</p>
          {trustSummary.uncertainFields.length > 0 && (
            <div className="bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] rounded-xl p-3 space-y-1">
              <div className="font-semibold text-[var(--color-warning-text)] flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  Confirm with the organizer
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
                Other sources{' '}
              </span>
              {trustSummary.alternateSources
                .map((alt) => `${alt.sourceName} (${alt.sourceType})`)
                .join(' · ')}
            </div>
          )}

</div></details>
{(relatedResult.items.length>0 || (onExploreCategory && relatedResult.fallbackCategories.length>0)) && <details className={brief.fold}><summary><ListChecks/>Similar opportunities</summary>
<div>{relatedResult.items.length ? relatedResult.items.map(({opp:item})=>
<button key={item.id} className={brief.related} onClick={()=>onSelectOpportunity(item.id)}>{item.title} · {item.organization}<ChevronRight/></button>) : (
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

)}</div></details>}
<div className="flex flex-wrap items-center justify-between gap-2">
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
            Report a problem
          </Button>
</div>
      </div>
    </AccessibleModal>
  );
}

export { OpportunityDetailDrawer };
