'use client';

import React, { useState, useMemo } from 'react';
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
    reminderDate?: string
  ) => Promise<void> | void;
  onRemoveApplication: (oppId: string) => Promise<void> | void;
  onReportOpportunity: (opp: OpportunityRecord) => void;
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
  const [isExpandedWidth, setIsExpandedWidth] = useState(false);
  const [externalClickPromptOppId, setExternalClickPromptOppId] = useState<
    string | null
  >(null);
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

  const isExternalPromptVisible = externalClickPromptOppId === opp.id;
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
        <span className="inline-flex items-center gap-1 font-semibold text-[#22D3EE]">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    }
    if (outcome === 'conflicts') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-[#F87171]">
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-[#FBBF24]">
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
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A7B4CC]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[#C4B5FD]">{opp.category}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#F8FAFC]">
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
                  ? 'text-[#C4B5FD]'
                  : trustSummary.trustTone === 'teal'
                  ? 'text-[#22D3EE]'
                  : trustSummary.trustTone === 'amber'
                  ? 'text-[#FBBF24]'
                  : 'text-[#A7B4CC]'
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
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A7B4CC] hover:text-[#F8FAFC] bg-[#18233B] hover:bg-[#22304E] border border-[#293650] rounded-lg transition-colors"
              title="Compare this opportunity side by side"
            >
              <Columns3 className="w-3 h-3" aria-hidden="true" />
              <span>Compare</span>
            </Link>
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A7B4CC] hover:text-[#F8FAFC] bg-[#18233B] hover:bg-[#22304E] border border-[#293650] rounded-lg transition-colors cursor-pointer"
              title="Copy shareable link to this opportunity"
            >
              <Share2 className="w-3 h-3" aria-hidden="true" />
              <span>Share link</span>
            </button>
            <button
              type="button"
              onClick={() => setIsExpandedWidth((prev) => !prev)}
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#A7B4CC] hover:text-[#F8FAFC] bg-[#18233B] hover:bg-[#22304E] border border-[#293650] rounded-lg transition-colors cursor-pointer"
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
      <div className="space-y-6 text-xs text-[#A7B4CC]">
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
            SECTION 2 — PRIMARY ACTION AREA, PRE-APPLICATION SUMMARY & TRACKER
           ========================================================= */}
        <section
          aria-label="Primary actions and pre-application summary"
          className="bg-[#0B1020] border border-[#293650] rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pb-4 border-b border-[#293650]">
            <div>
              <div className="text-[11px] text-[#A7B4CC]">
                Eligibility Assessment
              </div>
              <div
                className={`font-bold mt-0.5 ${
                  eligibilityBreakdown.overallStatus === 'Eligible'
                    ? 'text-[#22D3EE]'
                    : eligibilityBreakdown.overallStatus === 'Not eligible'
                    ? 'text-[#F87171]'
                    : 'text-[#FBBF24]'
                }`}
              >
                {eligibilityBreakdown.plainHeading}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-[#A7B4CC]">
                Deadline &amp; Status
              </div>
              <div className="font-mono tabular-nums font-bold text-[#F8FAFC] mt-0.5">
                {deadlineStatus.deadlineDateLabel}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-[#A7B4CC]">
                Required Documents
              </div>
              <div className="font-bold text-[#F8FAFC] mt-0.5">
                {documentChecklist.isSupportedBySource
                  ? `${readyDocsCount} / ${documentChecklist.items.length} ready (${documentChecklist.items.length} listed)`
                  : 'Check official notice'}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-[#A7B4CC]">
                Official Destination
              </div>
              <div className="font-bold text-[#F8FAFC] mt-0.5 truncate">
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
                    className="px-4 py-2.5 min-h-[40px] text-xs font-semibold text-[#64748B] bg-[#18233B] border border-[#293650] rounded-xl inline-flex items-center gap-1.5 cursor-not-allowed"
                  >
                    <span>{primaryAction.label}</span>
                  </button>
                ) : (
                  <a
                    href={primaryAction.targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setExternalClickPromptOppId(opp.id)}
                    className={`px-4 py-2.5 min-h-[40px] text-xs font-semibold rounded-full inline-flex items-center gap-1.5 transition-colors ${
                      deadlineStatus.isExpiredOrClosed
                        ? 'bg-[#18233B] hover:bg-[#22304E] text-[#F8FAFC] border border-[#293650]'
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
                    className="px-3.5 py-2 min-h-[38px] text-xs font-semibold text-[#F8FAFC] bg-[#18233B] hover:bg-[#22304E] border border-[#293650] rounded-xl inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>View official notification</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
              <p className="text-[11px] text-[#A7B4CC]">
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
                  <div className="flex items-center gap-1.5 bg-[#121A2F] border border-[#293650] rounded-xl px-3 py-1.5">
                    <Bookmark
                      className="w-3.5 h-3.5 text-[#C4B5FD] fill-[#C4B5FD]"
                      aria-hidden="true"
                    />
                    <span className="text-[11px] font-semibold text-[#A7B4CC]">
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
                      className="text-xs font-bold text-[#F8FAFC] bg-transparent focus:outline-none cursor-pointer py-1"
                    >
                      {APPLICATION_STAGES.map((st) => (
                        <option key={st} value={st} className="bg-[#121A2F]">
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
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
                    className="p-2 text-[#A7B4CC] hover:text-[#F87171] hover:bg-[#F87171]/10 rounded-lg transition-colors cursor-pointer"
                    title="Remove from Saved & Application Tracker"
                    aria-label="Remove from Saved & Application Tracker"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {isExternalPromptVisible && (
            <div className="bg-[#18233B] border border-[#8B5CF6]/40 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[#F8FAFC]">
                  Opened official portal in a new tab
                </div>
                <p className="text-[11px] text-[#A7B4CC] mt-0.5">
                  EligibleIQ does not automatically mark opportunities as Applied
                  when you open an external link. Would you like to update your
                  personal Application Tracker?
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onSaveOrUpdateApplication(
                      opp,
                      'Preparing',
                      savedRecord?.notes,
                      savedRecord?.reminderDate
                    );
                    setExternalClickPromptOppId(null);
                  }}
                >
                  Mark as Preparing
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const todayIso = new Date().toISOString().slice(0, 10);
                    onSaveOrUpdateApplication(
                      opp,
                      'Applied',
                      savedRecord?.notes || `Applied on ${todayIso}`,
                      savedRecord?.reminderDate
                    );
                    setExternalClickPromptOppId(null);
                  }}
                >
                  Mark as Applied
                </Button>
                <button
                  type="button"
                  onClick={() => setExternalClickPromptOppId(null)}
                  className="px-2 py-1 text-[11px] text-[#A7B4CC] hover:text-[#F8FAFC] cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {isTrackerEditorOpen && (
            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-4 space-y-3">
              <div className="font-semibold text-[#F8FAFC]">
                Personal Application Tracker Details (Synced to your account)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#A7B4CC] mb-1">
                    Reminder / Target Date
                  </label>
                  <TextInput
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
                  <label className="block text-[11px] font-semibold text-[#A7B4CC] mb-1">
                    Official Portal Reference / Application ID (Optional)
                  </label>
                  <TextInput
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
                <label className="block text-[11px] font-semibold text-[#A7B4CC] mb-1">
                  Personal Preparation Notes
                </label>
                <TextareaInput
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
            SECTION 3 — DEADLINE & APPLICATION STATUS
           ========================================================= */}
        <section
          aria-label="Deadline and application timeline"
          className="border border-[#293650] rounded-2xl p-4 sm:p-5 space-y-3 bg-[#0B1020]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-display font-bold text-[#F8FAFC] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
              <span>Deadline &amp; Application Window</span>
            </h3>
            <DeadlineIndicator deadline={opp.deadline} />
          </div>

          <p className="text-[#A7B4CC]">{deadlineStatus.sublabel}</p>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="text-[11px] text-[#A7B4CC]">Opening Date</div>
              <div className="font-mono tabular-nums font-semibold text-[#F8FAFC] mt-0.5">
                {deadlineStatus.openingDateLabel}
              </div>
            </div>

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="text-[11px] text-[#A7B4CC]">
                Application Deadline
              </div>
              <div className="font-mono tabular-nums font-semibold text-[#F8FAFC] mt-0.5">
                {canonicalDeadline?.istDisplayLabel ||
                  deadlineStatus.deadlineDateLabel}
              </div>
            </div>

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="text-[11px] text-[#A7B4CC]">Time Remaining</div>
              <div className="font-mono tabular-nums font-semibold text-[#F8FAFC] mt-0.5">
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

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="text-[11px] text-[#A7B4CC]">
                Deadline State &amp; Source Check
              </div>
              <div className="font-semibold text-[#F8FAFC] mt-0.5">
                {canonicalDeadline?.stateBadgeLabel || opp.deadlineType}
              </div>
              <div className="text-[10px] font-mono text-[#A7B4CC] mt-0.5">
                Checked: {opp.lastChecked || 'Unverified'}
              </div>
            </div>
          </div>

          {canonicalDeadline?.isExtended &&
            canonicalDeadline.previousDeadlineDateKey && (
              <div
                className="text-[11px] text-[#22D3EE] bg-[#22D3EE]/10 border border-[#22D3EE]/30 rounded-xl px-3 py-2 flex items-center gap-2"
                data-testid="detail-deadline-extended-banner"
              >
                <CheckCircle2
                  className="w-3.5 h-3.5 shrink-0 text-[#22D3EE]"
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
            <div className="text-[11px] text-[#FBBF24] bg-[#FBBF24]/10 border border-[#FBBF24]/30 rounded-xl px-3 py-2 flex items-center gap-2">
              <AlertTriangle
                className="w-3.5 h-3.5 shrink-0 text-[#FBBF24]"
                aria-hidden="true"
              />
              <span>{deadlineStatus.warningBanner}</span>
            </div>
          )}

          {/* Selectable Personalized Reminder Offsets (Prompt 25 Section 3) */}
          {canonicalDeadline &&
            canonicalDeadline.state !== 'expired' &&
            canonicalDeadline.state !== 'rolling' &&
            canonicalDeadline.state !== 'unknown' &&
            onToggleScheduledReminderOffset && (
              <div
                className="bg-[#121A2F] border border-[#293650] rounded-xl p-3.5 space-y-2.5"
                data-testid="detail-reminder-offsets-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                    <Bell
                      className="w-3.5 h-3.5 text-[#22D3EE]"
                      aria-hidden="true"
                    />
                    <span>Personalized Deadline Reminder Schedule</span>
                  </div>
                  <span className="text-[11px] text-[#A7B4CC]">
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
                        onClick={() =>
                          onToggleScheduledReminderOffset(opp, item.key)
                        }
                        data-testid={`detail-reminder-offset-${item.key}`}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          isEnabled
                            ? 'bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#C4B5FD]'
                            : 'bg-[#0B1020] border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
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
            SECTION 4 & 6 — ELIGIBILITY SUMMARY & BREAKDOWN TABLE
           ========================================================= */}
        <section
          aria-label="Eligibility assessment and requirement breakdown"
          className="border border-[#293650] rounded-2xl p-4 sm:p-5 space-y-4 bg-[#0B1020]"
          data-testid="detail-eligibility-section"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-bold text-[#F8FAFC] flex items-center gap-2">
                <UserCheck
                  className="w-4 h-4 text-[#22D3EE]"
                  aria-hidden="true"
                />
                <span>Eligibility Assessment &amp; Requirement Breakdown</span>
              </h3>
              <p className="text-[#A7B4CC] mt-0.5">
                {eligibilityBreakdown.plainSummary}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {eligibilityBreakdown.passportState && (
                <span
                  data-testid="detail-passport-state-badge"
                  className={`px-3 py-1.5 rounded-lg border font-bold text-xs ${
                    eligibilityBreakdown.passportState === 'Likely eligible'
                      ? 'bg-[#22D3EE]/15 border-[#22D3EE]/35 text-[#22D3EE]'
                      : eligibilityBreakdown.passportState === 'Potential mismatch'
                      ? 'bg-[#F87171]/15 border-[#F87171]/35 text-[#F87171]'
                      : eligibilityBreakdown.passportState === 'Not evaluated'
                      ? 'bg-[#64748B]/15 border-[#64748B]/35 text-[#94A3B8]'
                      : 'bg-[#FBBF24]/15 border-[#FBBF24]/35 text-[#FBBF24]'
                  }`}
                >
                  {eligibilityBreakdown.passportState}
                </span>
              )}
              <div
                className={`px-3 py-1.5 rounded-lg border font-bold text-xs ${
                  eligibilityBreakdown.overallStatus === 'Eligible'
                    ? 'bg-[#22D3EE]/15 border-[#22D3EE]/35 text-[#22D3EE]'
                    : eligibilityBreakdown.overallStatus === 'Not eligible'
                    ? 'bg-[#F87171]/15 border-[#F87171]/35 text-[#F87171]'
                    : 'bg-[#FBBF24]/15 border-[#FBBF24]/35 text-[#FBBF24]'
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
                className="bg-[#121A2F] border border-[#293650] rounded-xl p-3.5 space-y-2"
                data-testid="detail-concise-eligibility-summary"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#C4B5FD]">
                    Eligibility Passport Snapshot
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToPassport('education');
                    }}
                    className="text-[11px] font-semibold text-[#22D3EE] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>View or Edit Passport</span>
                    <ChevronRight className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {eligibilityBreakdown.conciseSummaryBullets.map((bullet) => (
                    <li
                      key={bullet.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#F8FAFC]"
                    >
                      <div className="flex items-start gap-2">
                        <span className="text-[#22D3EE] font-bold mt-0.5">•</span>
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
                          className="text-[11px] font-semibold text-[#C4B5FD] hover:text-[#22D3EE] underline underline-offset-2 cursor-pointer"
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
            <div className="bg-[#FBBF24]/10 border border-[#FBBF24]/30 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-[#FBBF24]">
                  Missing Opportunity Passport details:{' '}
                  {eligibilityBreakdown.missingProfileFields.join(', ')}
                </div>
                <p className="text-[11px] text-[#A7B4CC] mt-0.5">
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

          <div className="overflow-x-auto border border-[#293650] rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#121A2F] border-b border-[#293650] text-[11px] font-semibold text-[#A7B4CC]">
                  <th className="py-2.5 px-3">Requirement</th>
                  <th className="py-2.5 px-3">Opportunity Requirement</th>
                  <th className="py-2.5 px-3">Your Profile</th>
                  <th className="py-2.5 px-3">Result</th>
                  <th className="py-2.5 px-3">Evidence Basis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293650] text-xs">
                {eligibilityBreakdown.rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#121A2F]">
                    <td className="py-3 px-3 align-top font-semibold text-[#F8FAFC]">
                      {row.requirementLabel}
                    </td>
                    <td className="py-3 px-3 align-top text-[#F8FAFC]">
                      <div>{row.opportunityRequirementText}</div>
                      <div className="text-[11px] text-[#A7B4CC] mt-0.5">
                        {row.explanation}
                      </div>
                    </td>
                    <td className="py-3 px-3 align-top text-[#F8FAFC]">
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
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#22D3EE] hover:underline cursor-pointer"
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
                      <div className="font-medium text-[#F8FAFC]">
                        {row.evidenceBasis}
                      </div>
                      <div className="text-[11px] text-[#A7B4CC] mt-0.5">
                        {row.evidenceExcerpt}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* PROMPT 24: EXPLAINABLE REQUIREMENT-BY-REQUIREMENT EVALUATION & RELEVANCE SUMMARY */}
          {eligibilityBreakdown.explainableEvaluations &&
            eligibilityBreakdown.explainableEvaluations.length > 0 && (
              <div
                className="bg-[#121A2F] border border-[#293650] rounded-xl p-3.5 space-y-3"
                data-testid="detail-prompt24-explainable-table"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#F8FAFC]">
                    Rule-by-Rule Hard Eligibility &amp; Relevance Audit
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    {eligibilityBreakdown.canonicalOutcome && (
                      <span className="font-mono px-2 py-0.5 rounded bg-[#0B1020] border border-[#293650] text-[#22D3EE]">
                        Outcome: {eligibilityBreakdown.canonicalOutcome}
                      </span>
                    )}
                    {eligibilityBreakdown.relevanceBand && (
                      <span className="font-mono px-2 py-0.5 rounded bg-[#0B1020] border border-[#293650] text-[#C4B5FD]">
                        Fit: {eligibilityBreakdown.relevanceBand} ({eligibilityBreakdown.relevanceScore ?? 0}/100)
                      </span>
                    )}
                  </div>
                </div>

                {eligibilityBreakdown.matchingReasons &&
                  eligibilityBreakdown.matchingReasons.length > 0 && (
                    <div className="text-xs text-[#22D3EE] space-y-1">
                      {eligibilityBreakdown.matchingReasons
                        .slice(0, 3)
                        .map((reason, idx) => (
                          <div key={idx} className="flex items-start gap-1.5">
                            <span>✓</span>
                            <span>{reason}</span>
                          </div>
                        ))}
                    </div>
                  )}

                {eligibilityBreakdown.mismatchReasons &&
                  eligibilityBreakdown.mismatchReasons.length > 0 && (
                    <div className="text-xs text-[#F87171] space-y-1">
                      {eligibilityBreakdown.mismatchReasons.map((reason, idx) => (
                        <div key={idx} className="flex items-start gap-1.5">
                          <span>✕</span>
                          <span>{reason}</span>
                        </div>
                      ))}
                    </div>
                  )}

                <div className="overflow-x-auto border border-[#293650] rounded-lg">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#0B1020] border-b border-[#293650] text-[11px] text-[#A7B4CC]">
                        <th className="py-2 px-2.5">Requirement</th>
                        <th className="py-2 px-2.5">Rule Type</th>
                        <th className="py-2 px-2.5">Your Value</th>
                        <th className="py-2 px-2.5">Required Value</th>
                        <th className="py-2 px-2.5">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#293650]">
                      {eligibilityBreakdown.explainableEvaluations.map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2 px-2.5 font-medium text-[#F8FAFC]">
                            {ev.requirement}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[11px] text-[#A7B4CC]">
                            {ev.importance === 'mandatory'
                              ? 'Mandatory'
                              : 'Preferred'}
                          </td>
                          <td className="py-2 px-2.5 text-[#F8FAFC]">
                            {ev.studentValue}
                          </td>
                          <td className="py-2 px-2.5 text-[#A7B4CC]">
                            {ev.requiredValue}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[11px]">
                            <span
                              className={
                                ev.result === 'Pass'
                                  ? 'text-[#22D3EE]'
                                  : ev.result === 'Fail'
                                  ? 'text-[#F87171]'
                                  : ev.result === 'Unknown'
                                  ? 'text-[#FBBF24]'
                                  : 'text-[#94A3B8]'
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

          <p className="text-[11px] text-[#A7B4CC]">
            {eligibilityBreakdown.disclaimer}
          </p>
        </section>

        {/* =========================================================
            SECTION 5 — BENEFITS & OPPORTUNITY OVERVIEW
           ========================================================= */}
        <section
          aria-label="Benefits and opportunity overview"
          className="border border-[#293650] rounded-2xl p-4 sm:p-5 space-y-4 bg-[#0B1020]"
        >
          <h3 className="text-sm font-display font-bold text-[#F8FAFC] flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#C4B5FD]" aria-hidden="true" />
            <span>Benefits &amp; Opportunity Overview</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3.5">
              <div className="text-[11px] text-[#A7B4CC]">
                Monetary Compensation / Grant / Prize
              </div>
              <div className="font-mono tabular-nums font-bold text-[#F8FAFC] text-sm mt-1">
                {benefitsOverview.monetaryHeadline}
              </div>
              <div className="text-[11px] text-[#A7B4CC] mt-0.5">
                {benefitsOverview.compensationTypeLabel}
              </div>
            </div>

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3.5">
              <div className="text-[11px] text-[#A7B4CC]">
                Work Mode &amp; Location
              </div>
              <div className="font-bold text-[#F8FAFC] text-sm mt-1">
                {opp.workMode} · {opp.location}
              </div>
              <div className="text-[11px] text-[#A7B4CC] mt-0.5">
                Role / Program Type: {opp.classification}
              </div>
            </div>

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3.5">
              <div className="text-[11px] text-[#A7B4CC]">
                Career &amp; Academic Value
              </div>
              <div className="font-bold text-[#F8FAFC] text-sm mt-1">
                {opp.ppoAvailable
                  ? 'PPO / Full-Time Conversion Pathway'
                  : opp.firstYearFriendly
                  ? 'Early-Undergraduate Foundation'
                  : `Verified ${opp.category} Credential`}
              </div>
              <div className="text-[11px] text-[#A7B4CC] mt-0.5">
                Host: {opp.organization}
              </div>
            </div>
          </div>

          {benefitsOverview.nonMonetaryHighlights.length > 0 && (
            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3.5">
              <div className="font-semibold text-[#F8FAFC] mb-1.5">
                Non-Monetary &amp; Career Highlights
              </div>
              <ul className="space-y-1 text-[#A7B4CC]">
                {benefitsOverview.nonMonetaryHighlights.map((item, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <CheckCircle2
                      className="w-3.5 h-3.5 text-[#22D3EE] shrink-0"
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
            SECTION 7 — APPLICATION PROCESS & SELECTION STAGES
           ========================================================= */}
        <section
          aria-label="Application process and selection stages"
          className="border border-[#293650] rounded-2xl p-4 sm:p-5 space-y-3 bg-[#0B1020]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-display font-bold text-[#F8FAFC] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
              <span>Application Process &amp; Selection Stages</span>
            </h3>
            <span className="text-[11px] font-medium text-[#A7B4CC]">
              {applicationSteps.isSourceSpecific
                ? `Published process from ${opp.sourceName}`
                : 'General preparation workflow (Detailed stages not specified in source)'}
            </span>
          </div>

          <ol className="space-y-2.5">
            {applicationSteps.steps.map((step) => (
              <li
                key={step.stepNumber}
                className="flex items-start gap-3 bg-[#121A2F] border border-[#293650] rounded-xl p-3"
              >
                <span className="w-6 h-6 rounded-full bg-[#8B5CF6] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {step.stepNumber}
                </span>
                <div>
                  <div className="font-semibold text-[#F8FAFC]">
                    {step.title}
                  </div>
                  <p className="text-[#A7B4CC] mt-0.5">{step.description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* =========================================================
            SECTION 8 — INTERACTIVE DOCUMENT READINESS CHECKLIST
           ========================================================= */}
        <section
          aria-label="Document readiness checklist"
          className="border border-[#293650] rounded-2xl p-4 sm:p-5 space-y-4 bg-[#0B1020]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-[#F8FAFC] flex items-center gap-2">
                <ListChecks
                  className="w-4 h-4 text-[#C4B5FD]"
                  aria-hidden="true"
                />
                <span>Document &amp; Requirement Readiness Checklist</span>
              </h3>
              <p className="text-[11px] text-[#A7B4CC] mt-0.5">
                Track your document preparation locally before opening the
                external portal. No file uploads required.
              </p>
            </div>

            {documentChecklist.isSupportedBySource && (
              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums font-semibold text-[#F8FAFC]">
                  {readyDocsCount} / {documentChecklist.items.length} Ready
                </span>
                <button
                  type="button"
                  onClick={() => {
                    resetOpportunityChecklist(opp.id);
                    setChecklistRevision((r) => r + 1);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-[#A7B4CC] hover:text-[#F8FAFC] cursor-pointer"
                  title="Reset checklist status for this opportunity"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>
            )}
          </div>

          {!documentChecklist.isSupportedBySource ? (
            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-4 text-[#A7B4CC]">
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
                      ? 'bg-[#8B5CF6]/10 border-[#8B5CF6]/35'
                      : item.status === 'in_progress'
                      ? 'bg-[#FBBF24]/10 border-[#FBBF24]/35'
                      : 'bg-[#121A2F] border-[#293650]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#F8FAFC]">
                          {item.name}
                        </span>
                        <span className="text-[11px] font-semibold text-[#C4B5FD] bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 px-2 py-0.5 rounded">
                          {item.requirementLevel}
                        </span>
                        <span className="text-[11px] text-[#A7B4CC]">
                          ({item.evidenceSource})
                        </span>
                      </div>
                      <p className="text-[11px] text-[#A7B4CC]">
                        {item.preparationGuidance}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 shrink-0">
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
                            onClick={() =>
                              handleChecklistStatusChange(item.id, st)
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? st === 'ready'
                                  ? 'bg-[#5835dc] text-white'
                                  : st === 'in_progress'
                                  ? 'bg-[#FBBF24] text-[#0B1020]'
                                  : 'bg-[#8B5CF6] text-white'
                                : 'bg-[#0B1020] border border-[#293650] text-[#A7B4CC] hover:text-[#F8FAFC]'
                            }`}
                          >
                            {READINESS_STATUS_LABELS[st]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2.5 border-t border-[#293650] flex items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Personal note for ${item.name}`}
                      placeholder={`Add personal note for ${item.name} (e.g., "Requested from HoD on Monday" or Drive link)...`}
                      value={item.personalNote}
                      onChange={(e) =>
                        handleChecklistNoteChange(item.id, e.target.value)
                      }
                      className="w-full text-[11px] bg-[#0B1020] border border-[#293650] rounded-lg px-2.5 py-1.5 text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#22D3EE]"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* =========================================================
            SECTION 9 — OFFICIAL SOURCE & VERIFICATION PANEL
           ========================================================= */}
        <section
          aria-label="Official source and verification provenance"
          className="border border-[#293650] rounded-2xl p-4 sm:p-5 space-y-3.5 bg-[#0B1020]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-display font-bold text-[#F8FAFC] flex items-center gap-2">
              <ShieldCheck
                className="w-4 h-4 text-[#C4B5FD]"
                aria-hidden="true"
              />
              <span>Source Provenance &amp; Verification Record</span>
            </h3>
            <span
              className={`font-semibold px-2.5 py-1 rounded-lg border text-[11px] ${
                trustSummary.trustTone === 'emerald'
                  ? 'bg-[#8B5CF6]/15 border-[#8B5CF6]/35 text-[#C4B5FD]'
                  : trustSummary.trustTone === 'teal'
                  ? 'bg-[#22D3EE]/15 border-[#22D3EE]/35 text-[#22D3EE]'
                  : trustSummary.trustTone === 'amber'
                  ? 'bg-[#FBBF24]/15 border-[#FBBF24]/35 text-[#FBBF24]'
                  : 'bg-[#18233B] border-[#293650] text-[#A7B4CC]'
              }`}
            >
              {trustSummary.plainTrustLabel}
            </span>
          </div>

          <p className="text-[#A7B4CC]">{trustSummary.trustExplanation}</p>

          {trustSummary.trustIndicators && trustSummary.trustIndicators.length > 0 && (
            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3.5 space-y-2">
              <div className="text-[11px] font-semibold text-[#F8FAFC] uppercase tracking-wider">
                Verification &amp; Trust Signals
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {trustSummary.trustIndicators.map((ind) => (
                  <div
                    key={ind.slug}
                    className="flex items-start gap-2 text-xs border-l-2 pl-2.5 py-0.5 border-[#293650]"
                  >
                    <div className="space-y-0.5">
                      <div
                        className={`font-semibold ${
                          ind.tone === 'emerald'
                            ? 'text-[#C4B5FD]'
                            : ind.tone === 'teal'
                              ? 'text-[#22D3EE]'
                              : ind.tone === 'amber'
                                ? 'text-[#FBBF24]'
                                : 'text-[#F8FAFC]'
                        }`}
                      >
                        {ind.label}
                      </div>
                      <div className="text-[11px] text-[#A7B4CC] leading-snug">
                        {ind.meaning}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="text-[11px] text-[#A7B4CC]">
                Source Organization
              </div>
              <div className="font-semibold text-[#F8FAFC] mt-0.5">
                {trustSummary.sourceOrganization}
              </div>
            </div>

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="text-[11px] text-[#A7B4CC]">
                Source Classification
              </div>
              <div className="font-semibold text-[#F8FAFC] mt-0.5">
                {trustSummary.sourceClassification}
              </div>
            </div>

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="text-[11px] text-[#A7B4CC]">Last Checked</div>
              <div className="font-mono tabular-nums font-semibold text-[#F8FAFC] mt-0.5">
                {trustSummary.lastCheckedLabel}
              </div>
            </div>

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="text-[11px] text-[#A7B4CC]">Last Verified</div>
              <div className="font-mono tabular-nums font-semibold text-[#F8FAFC] mt-0.5">
                {trustSummary.lastVerifiedLabel}
              </div>
            </div>
          </div>

          <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#A7B4CC]">
                Official Application URL:
              </span>
              <span className="font-mono text-[11px] text-[#22D3EE] break-all">
                {trustSummary.officialApplicationUrl || 'Not available'}
              </span>
            </div>
            {trustSummary.urlsAreDistinct && trustSummary.officialDetailUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#293650]">
                <span className="text-[11px] font-semibold text-[#A7B4CC]">
                  Official Notification / Circular URL:
                </span>
                <span className="font-mono text-[11px] text-[#22D3EE] break-all">
                  {trustSummary.officialDetailUrl}
                </span>
              </div>
            )}
          </div>

          {trustSummary.uncertainFields.length > 0 && (
            <div className="bg-[#FBBF24]/10 border border-[#FBBF24]/30 rounded-xl p-3 space-y-1">
              <div className="font-semibold text-[#FBBF24] flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  Fields Requiring Direct Confirmation on Official Portal
                </span>
              </div>
              <ul className="list-disc list-inside text-[11px] text-[#A7B4CC] space-y-0.5">
                {trustSummary.uncertainFields.map((uf, i) => (
                  <li key={i}>{uf}</li>
                ))}
              </ul>
            </div>
          )}

          {trustSummary.alternateSources.length > 0 && (
            <div className="text-[11px] text-[#A7B4CC]">
              <span className="font-semibold text-[#F8FAFC]">
                Corroborating / Alternate Sources Preserved:{' '}
              </span>
              {trustSummary.alternateSources
                .map((alt) => `${alt.sourceName} (${alt.sourceType})`)
                .join(' · ')}
            </div>
          )}

          <div className="text-[11px] text-[#64748B]">
            All trademarks and program names belong to their respective owners.
            Listing or monitoring a source does not imply official partnership
            or endorsement.
          </div>
        </section>

        {/* =========================================================
            SECTION 12 — RECURRING PROGRAM WATCH
           ========================================================= */}
        {matchedRecurringProgram && (
          <section
            aria-label="Annual program watch and preparation checklist"
            className="border border-[#293650] rounded-2xl p-4 sm:p-5 bg-[#0B1020] space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-[#C4B5FD] uppercase tracking-wider">
                  Annual Recurring Flagship Cycle
                </div>
                <h3 className="text-sm font-display font-bold text-[#F8FAFC] mt-0.5">
                  {matchedRecurringProgram.name} ·{' '}
                  {matchedRecurringProgram.organization}
                </h3>
                <p className="text-[11px] text-[#A7B4CC]">
                  Typical Application Window:{' '}
                  <span className="font-mono font-semibold text-[#22D3EE]">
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

            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-3">
              <div className="font-semibold text-[#F8FAFC] mb-1.5">
                Recommended Advance Preparation Checklist
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[#A7B4CC]">
                {matchedRecurringProgram.preparationChecklist.map(
                  (prepItem, idx) => (
                    <li
                      key={idx}
                      className="bg-[#0B1020] border border-[#293650] rounded-lg p-2 flex items-start gap-1.5"
                    >
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-[#22D3EE] shrink-0 mt-0.5"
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
            SECTION 10 — SIMILAR & RELATED OPPORTUNITIES
           ========================================================= */}
        <section
          aria-label="Similar and related opportunities"
          className="border-t border-[#293650] pt-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-[#F8FAFC]">
                Similar &amp; Related Verified Opportunities
              </h3>
              <p className="text-[11px] text-[#A7B4CC]">
                Ranked by shared category, required skills, cohort eligibility,
                and active deadlines.
              </p>
            </div>
          </div>

          {relatedResult.items.length === 0 ? (
            <div className="bg-[#121A2F] border border-[#293650] rounded-xl p-4 space-y-2.5">
              <div className="font-semibold text-[#F8FAFC]">
                No close active matches in this exact niche right now
              </div>
              <p className="text-[11px] text-[#A7B4CC]">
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
                    <div className="text-[11px] font-medium text-[#22D3EE] px-1">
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
            SECTION 11 — REPORT AN ISSUE FOOTER
           ========================================================= */}
        <section
          aria-label="Report an issue with this opportunity"
          className="pt-4 border-t border-[#293650] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="text-[11px] text-[#A7B4CC]">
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
            className="text-[#F87171] hover:bg-[#F87171]/15 hover:text-[#F87171]"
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
