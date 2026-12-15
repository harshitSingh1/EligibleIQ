'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Edit3,
  ExternalLink,
  History,
  Link2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { CAREER_HUBS, type CareerHubId } from '@/lib/discovery/career-hubs';
import {
  OUTCOME_CLASSIFICATION_LABELS,
  PROGRAM_CONDITION_META,
  type ProgramCondition,
  type ProgramOutcomeClassification,
} from '@/lib/discovery/program-directory';
import type { AdminAuditEvent } from '@/lib/admin/admin-engine';
import {
  EXAM_CATEGORY_LABELS,
  PROGRAM_EXAM_LIFECYCLE_LABELS,
  PROGRAM_EXAM_VERIFICATION_LABELS,
  filterAndSortExams,
  filterAndSortPrograms,
  summarizeProgramExamStudio,
  type AuthoritativeExamDefinition,
  type AuthoritativeProgramRecord,
  type ExamDefinitionCategory,
  type ExamDefinitionUpsertInput,
  type ProgramExamLifecycleStatus,
  type ProgramUpsertInput,
} from '@/lib/programs-exams/types';
import {
  ProgramExamEntityArtwork,
  ProgramExamStudioHeroArtwork,
} from './AdminD06Artwork';
import AdminProgramEditorPanel from './AdminProgramEditorPanel';
import AdminExamEditorPanel, {
  type PublishedOpportunityOption,
} from './AdminExamEditorPanel';
import styles from './AdminD06ProgramExamStudio.module.css';

interface CanonicalProgramSummary {
  slug: string;
  name: string;
  organization: string;
  hub: CareerHubId;
  categoryLabel: string;
  outcomeClassification?: ProgramOutcomeClassification;
  programCondition?: ProgramCondition;
  geography?: string;
}

interface CanonicalExamSummary {
  exam: string;
  shortTitle: string;
  category: ExamDefinitionCategory;
  badge: string;
}

export interface AdminProgramExamWorkspaceProps {
  getToken: () => Promise<string | null>;
  canEdit: boolean;
  canPublish: boolean;
  canArchive: boolean;
  onRefreshParentOverview?: () => void;
}

type StudioTabId = 'programs' | 'exams' | 'mappings' | 'audit';
type EditorMode =
  | { kind: 'none' }
  | { kind: 'program'; record: AuthoritativeProgramRecord | null }
  | { kind: 'exam'; record: AuthoritativeExamDefinition | null };

const HUB_OPTIONS = Object.keys(CAREER_HUBS) as CareerHubId[];

function lifecycleStatusClass(status: ProgramExamLifecycleStatus): string {
  if (status === 'published') return styles.statusPublished;
  if (status === 'pending_review') return styles.statusPending;
  if (status === 'archived') return styles.statusArchived;
  return styles.statusDraft;
}

export default function AdminProgramExamWorkspace({
  getToken,
  canEdit,
  canPublish,
  canArchive,
  onRefreshParentOverview,
}: AdminProgramExamWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<StudioTabId>('programs');
  const [editorMode, setEditorMode] = useState<EditorMode>({ kind: 'none' });

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: 'info' | 'error';
    text: string;
  } | null>(null);

  const [programs, setPrograms] = useState<AuthoritativeProgramRecord[]>([]);
  const [exams, setExams] = useState<AuthoritativeExamDefinition[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditEvent[]>([]);
  const [publishedOpportunities, setPublishedOpportunities] = useState<
    PublishedOpportunityOption[]
  >([]);
  const [canonicalPrograms, setCanonicalPrograms] = useState<CanonicalProgramSummary[]>([]);
  const [canonicalExams, setCanonicalExams] = useState<CanonicalExamSummary[]>([]);

  // Program Library Filters
  const [progQuery, setProgQuery] = useState('');
  const [progHub, setProgHub] = useState<CareerHubId | 'all'>('all');
  const [progLifecycle, setProgLifecycle] = useState<ProgramExamLifecycleStatus | 'all'>('all');
  const [progSort, setProgSort] = useState<'updated_desc' | 'name_asc' | 'cycles_desc'>(
    'updated_desc'
  );
  const [baselineQuery, setBaselineQuery] = useState('');
  const [baselineHub, setBaselineHub] = useState<CareerHubId | 'all'>('all');

  // Exam Library Filters
  const [examQuery, setExamQuery] = useState('');
  const [examCategory, setExamCategory] = useState<ExamDefinitionCategory | 'all'>('all');
  const [examLifecycle, setExamLifecycle] = useState<ProgramExamLifecycleStatus | 'all'>('all');
  const [examSort, setExamSort] = useState<'updated_desc' | 'name_asc' | 'mappings_desc'>(
    'updated_desc'
  );

  // Save/Mutation State
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveFieldErrors, setSaveFieldErrors] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const token = await getToken();
      if (!token) {
        setLoadError('Admin session token is unavailable. Please sign in again.');
        setLoading(false);
        return;
      }
      const res = await fetch('/api/v1/admin/programs-exams', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setLoadError(
          json?.error?.message || 'Unable to load authoritative programs and examinations.'
        );
        setLoading(false);
        return;
      }
      const data = json.data || {};
      setPrograms(Array.isArray(data.programs) ? data.programs : []);
      setExams(Array.isArray(data.exams) ? data.exams : []);
      setAuditLogs(Array.isArray(data.auditLogs) ? data.auditLogs : []);
      setPublishedOpportunities(
        Array.isArray(data.publishedOpportunities) ? data.publishedOpportunities : []
      );
      setCanonicalPrograms(
        Array.isArray(data.canonicalPrograms) ? data.canonicalPrograms : []
      );
      setCanonicalExams(Array.isArray(data.canonicalExams) ? data.canonicalExams : []);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Network error loading Program & Exam Management.'
      );
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadWorkspace(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadWorkspace]);

  const callMutation = useCallback(
    async (payload: Record<string, unknown>) => {
      const token = await getToken();
      if (!token) {
        throw new Error('Admin authentication token missing.');
      }
      const res = await fetch('/api/v1/admin/programs-exams', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const err = new Error(
          json?.error?.message || 'Failed to save changes.'
        ) as Error & { details?: Record<string, string> };
        if (json?.error?.details && typeof json.error.details === 'object') {
          err.details = json.error.details as Record<string, string>;
        }
        throw err;
      }
      return json.data;
    },
    [getToken]
  );

  const handleSaveProgram = async (input: ProgramUpsertInput) => {
    setIsSaving(true);
    setSaveError(null);
    setSaveFieldErrors({});
    try {
      const data = await callMutation({ action: 'upsert_program', program: input });
      const saved = data.program as AuthoritativeProgramRecord;
      setPrograms((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      if (data.auditEvent) {
        setAuditLogs((prev) => [data.auditEvent as AdminAuditEvent, ...prev]);
      }
      setActionBanner({
        type: 'info',
        text: `Saved program "${saved.name}" (${PROGRAM_EXAM_LIFECYCLE_LABELS[saved.lifecycleStatus]}).`,
      });
      setEditorMode({ kind: 'none' });
      onRefreshParentOverview?.();
    } catch (err) {
      const typed = err as Error & { details?: Record<string, string> };
      setSaveError(typed.message || 'Unable to save program.');
      setSaveFieldErrors(typed.details || {});
    } finally {
      setIsSaving(false);
    }
  };

  const handleTransitionProgram = async (
    programId: string,
    targetLifecycle: ProgramExamLifecycleStatus,
    reason?: string
  ) => {
    setBusyId(programId);
    setSaveError(null);
    try {
      const data = await callMutation({
        action: 'transition_program_lifecycle',
        programId,
        targetLifecycle,
        reason,
      });
      const updated = data.program as AuthoritativeProgramRecord;
      setPrograms((prev) => [updated, ...prev.filter((p) => p.id !== updated.id)]);
      if (data.auditEvent) {
        setAuditLogs((prev) => [data.auditEvent as AdminAuditEvent, ...prev]);
      }
      setActionBanner({
        type: 'info',
        text: `Updated "${updated.name}" to ${PROGRAM_EXAM_LIFECYCLE_LABELS[updated.lifecycleStatus]}.`,
      });
      if (editorMode.kind === 'program' && editorMode.record?.id === updated.id) {
        setEditorMode({ kind: 'program', record: updated });
      }
      onRefreshParentOverview?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update program status.';
      setSaveError(message);
      setActionBanner({ type: 'error', text: message });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveExam = async (input: ExamDefinitionUpsertInput) => {
    setIsSaving(true);
    setSaveError(null);
    setSaveFieldErrors({});
    try {
      const data = await callMutation({ action: 'upsert_exam', exam: input });
      const saved = data.exam as AuthoritativeExamDefinition;
      setExams((prev) => [saved, ...prev.filter((e) => e.id !== saved.id)]);
      if (data.auditEvent) {
        setAuditLogs((prev) => [data.auditEvent as AdminAuditEvent, ...prev]);
      }
      setActionBanner({
        type: 'info',
        text: `Saved examination "${saved.officialName}" (${PROGRAM_EXAM_LIFECYCLE_LABELS[saved.lifecycleStatus]}).`,
      });
      setEditorMode({ kind: 'none' });
      onRefreshParentOverview?.();
    } catch (err) {
      const typed = err as Error & { details?: Record<string, string> };
      setSaveError(typed.message || 'Unable to save examination definition.');
      setSaveFieldErrors(typed.details || {});
    } finally {
      setIsSaving(false);
    }
  };

  const handleTransitionExam = async (
    examId: string,
    targetLifecycle: ProgramExamLifecycleStatus,
    reason?: string
  ) => {
    setBusyId(examId);
    setSaveError(null);
    try {
      const data = await callMutation({
        action: 'transition_exam_lifecycle',
        examId,
        targetLifecycle,
        reason,
      });
      const updated = data.exam as AuthoritativeExamDefinition;
      setExams((prev) => [updated, ...prev.filter((e) => e.id !== updated.id)]);
      if (data.auditEvent) {
        setAuditLogs((prev) => [data.auditEvent as AdminAuditEvent, ...prev]);
      }
      setActionBanner({
        type: 'info',
        text: `Updated "${updated.officialName}" to ${PROGRAM_EXAM_LIFECYCLE_LABELS[updated.lifecycleStatus]}.`,
      });
      if (editorMode.kind === 'exam' && editorMode.record?.id === updated.id) {
        setEditorMode({ kind: 'exam', record: updated });
      }
      onRefreshParentOverview?.();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to update examination status.';
      setSaveError(message);
      setActionBanner({ type: 'error', text: message });
    } finally {
      setBusyId(null);
    }
  };

  const handleAdoptCanonicalProgram = async (canonicalSlug: string) => {
    setBusyId(`adopt-prog-${canonicalSlug}`);
    setActionBanner(null);
    try {
      const data = await callMutation({
        action: 'adopt_canonical_program',
        canonicalSlug,
      });
      const created = data.program as AuthoritativeProgramRecord;
      setPrograms((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      if (data.auditEvent) {
        setAuditLogs((prev) => [data.auditEvent as AdminAuditEvent, ...prev]);
      }
      setActionBanner({
        type: 'info',
        text: data.preservedExisting
          ? `"${created.name}" is already managed in Firestore. Opened existing authoritative record without overwriting edits.`
          : `Adopted "${created.name}" into Firestore governance as Draft. Review and add explicit cycles before publishing.`,
      });
      setEditorMode({ kind: 'program', record: created });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to adopt canonical program.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleOnboardFilteredBaseline = async (slugsToOnboard: string[]) => {
    if (slugsToOnboard.length === 0) return;
    setBusyId('onboard-batch-programs');
    setActionBanner(null);
    try {
      const data = await callMutation({
        action: 'onboard_canonical_programs',
        canonicalSlugs: slugsToOnboard,
      });
      const createdList = Array.isArray(data.createdPrograms)
        ? (data.createdPrograms as AuthoritativeProgramRecord[])
        : [];
      if (createdList.length > 0) {
        setPrograms((prev) => {
          const createdIds = new Set(createdList.map((p) => p.id));
          return [...createdList, ...prev.filter((p) => !createdIds.has(p.id))];
        });
      }
      if (data.auditEvent) {
        setAuditLogs((prev) => [data.auditEvent as AdminAuditEvent, ...prev]);
      }
      setActionBanner({
        type: 'info',
        text: `Idempotent onboarding complete: ${data.createdCount ?? createdList.length} draft program record(s) created, ${data.skippedExistingCount ?? 0} existing record(s) preserved. Baseline guides remain separate from live actionable openings.`,
      });
      onRefreshParentOverview?.();
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to onboard baseline programs.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleOnboardAllCanonicalExams = async (examNamesToOnboard: string[]) => {
    if (examNamesToOnboard.length === 0) return;
    setBusyId('onboard-batch-exams');
    setActionBanner(null);
    try {
      const data = await callMutation({
        action: 'onboard_canonical_exams',
        canonicalExamNames: examNamesToOnboard,
      });
      const createdList = Array.isArray(data.createdExams)
        ? (data.createdExams as AuthoritativeExamDefinition[])
        : [];
      if (createdList.length > 0) {
        setExams((prev) => {
          const createdIds = new Set(createdList.map((e) => e.id));
          return [...createdList, ...prev.filter((e) => !createdIds.has(e.id))];
        });
      }
      if (data.auditEvent) {
        setAuditLogs((prev) => [data.auditEvent as AdminAuditEvent, ...prev]);
      }
      setActionBanner({
        type: 'info',
        text: `Idempotent exam onboarding complete: ${data.createdCount ?? createdList.length} draft examination definition(s) created, ${data.skippedExistingCount ?? 0} existing record(s) preserved.`,
      });
      onRefreshParentOverview?.();
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to onboard baseline examinations.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAdoptCanonicalExam = async (canonicalExamName: string) => {
    setBusyId(`adopt-exam-${canonicalExamName}`);
    setActionBanner(null);
    try {
      const data = await callMutation({
        action: 'adopt_canonical_exam',
        canonicalExamName,
      });
      const created = data.exam as AuthoritativeExamDefinition;
      setExams((prev) => [created, ...prev.filter((e) => e.id !== created.id)]);
      if (data.auditEvent) {
        setAuditLogs((prev) => [data.auditEvent as AdminAuditEvent, ...prev]);
      }
      setActionBanner({
        type: 'info',
        text: `Adopted "${created.officialName}" into Firestore governance as Draft. Add papers and explicit opportunity mappings before publishing.`,
      });
      setEditorMode({ kind: 'exam', record: created });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to adopt canonical examination.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const summary = useMemo(
    () => summarizeProgramExamStudio(programs, exams),
    [programs, exams]
  );

  const filteredPrograms = useMemo(
    () =>
      filterAndSortPrograms(programs, {
        query: progQuery,
        hub: progHub,
        lifecycle: progLifecycle,
        sort: progSort,
      }),
    [programs, progQuery, progHub, progLifecycle, progSort]
  );

  const filteredExams = useMemo(
    () =>
      filterAndSortExams(exams, {
        query: examQuery,
        category: examCategory,
        lifecycle: examLifecycle,
        sort: examSort,
      }),
    [exams, examQuery, examCategory, examLifecycle, examSort]
  );

  const managedProgramSlugs = useMemo(
    () => new Set(programs.map((p) => p.slug)),
    [programs]
  );
  const unadoptedCanonicalPrograms = useMemo(
    () => canonicalPrograms.filter((p) => !managedProgramSlugs.has(p.slug)),
    [canonicalPrograms, managedProgramSlugs]
  );
  const filteredBaselinePrograms = useMemo(() => {
    const q = baselineQuery.trim().toLowerCase();
    return unadoptedCanonicalPrograms.filter((item) => {
      if (baselineHub !== 'all' && item.hub !== baselineHub) return false;
      if (!q) return true;
      return `${item.name} ${item.organization} ${item.categoryLabel} ${item.slug}`
        .toLowerCase()
        .includes(q);
    });
  }, [unadoptedCanonicalPrograms, baselineHub, baselineQuery]);

  const managedExamKeys = useMemo(
    () => new Set(exams.map((e) => e.officialName.trim().toLowerCase())),
    [exams]
  );
  const unadoptedCanonicalExams = useMemo(
    () =>
      canonicalExams.filter((e) => !managedExamKeys.has(e.exam.trim().toLowerCase())),
    [canonicalExams, managedExamKeys]
  );

  const oppById = useMemo(() => {
    const map = new Map<string, PublishedOpportunityOption>();
    for (const o of publishedOpportunities) {
      map.set(o.id, o);
    }
    return map;
  }, [publishedOpportunities]);

  const allMappings = useMemo(
    () =>
      exams.flatMap((exam) =>
        (exam.explicitMappings || []).map((mapping) => ({
          exam,
          mapping,
        }))
      ),
    [exams]
  );

  // Full Editor Views
  if (editorMode.kind === 'program') {
    return (
      <AdminProgramEditorPanel
        initialRecord={editorMode.record}
        canEdit={canEdit}
        canPublish={canPublish}
        canArchive={canArchive}
        isSaving={isSaving}
        serverError={saveError}
        serverFieldErrors={saveFieldErrors}
        onCancel={() => {
          setSaveError(null);
          setSaveFieldErrors({});
          setEditorMode({ kind: 'none' });
        }}
        onSave={handleSaveProgram}
        onTransitionLifecycle={handleTransitionProgram}
      />
    );
  }

  if (editorMode.kind === 'exam') {
    return (
      <AdminExamEditorPanel
        initialRecord={editorMode.record}
        publishedOpportunities={publishedOpportunities}
        canEdit={canEdit}
        canPublish={canPublish}
        canArchive={canArchive}
        isSaving={isSaving}
        serverError={saveError}
        serverFieldErrors={saveFieldErrors}
        onCancel={() => {
          setSaveError(null);
          setSaveFieldErrors({});
          setEditorMode({ kind: 'none' });
        }}
        onSave={handleSaveExam}
        onTransitionLifecycle={handleTransitionExam}
      />
    );
  }

  return (
    <div className={styles.studioRoot} data-testid="admin-programs-exams-studio">
      {/* Hero Banner */}
      <section className={styles.heroCard} aria-labelledby="pe-hero-title">
        <div className={styles.heroCopy}>
          <span className={styles.kicker}>
            <span className={styles.kickerDot} aria-hidden="true" />
            Authoritative Program &amp; Exam Governance
          </span>
          <h1 id="pe-hero-title" className={styles.heroTitle}>
            Programs, Application Cycles &amp; Examination Definitions
          </h1>
          <p className={styles.heroLead}>
            Maintain recurring student programs with independently recorded cycles, official
            examination scorecards, and explicit mappings to live verified career opportunities.
          </p>
          <div className={styles.heroActions}>
            {canEdit && (
              <>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => {
                    setSaveError(null);
                    setSaveFieldErrors({});
                    setEditorMode({ kind: 'program', record: null });
                  }}
                >
                  <Plus size={15} aria-hidden="true" />
                  New Recurring Program
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => {
                    setSaveError(null);
                    setSaveFieldErrors({});
                    setEditorMode({ kind: 'exam', record: null });
                  }}
                >
                  <Plus size={15} aria-hidden="true" />
                  New Examination Definition
                </button>
              </>
            )}
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={() => void loadWorkspace()}
              disabled={loading}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              Refresh
            </button>
          </div>
        </div>

        <div className={styles.heroArtworkWrap} aria-hidden="true">
          <ProgramExamStudioHeroArtwork className={styles.heroArtwork} />
        </div>
      </section>

      {/* Compact Operational Summary */}
      <section className={styles.summaryStrip} aria-label="Authoritative catalogue summary">
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Managed Programs</span>
          <span className={styles.summaryValue}>{summary.totalPrograms}</span>
          <span className={styles.summaryHint}>{summary.publishedPrograms} published</span>
        </div>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Explicit Cycles</span>
          <span className={styles.summaryValue}>{summary.recordedCycles}</span>
          <span className={styles.summaryHint}>Independently recorded</span>
        </div>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Exam Definitions</span>
          <span className={styles.summaryValue}>{summary.totalExams}</span>
          <span className={styles.summaryHint}>{summary.publishedExams} published</span>
        </div>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Explicit Mappings</span>
          <span className={styles.summaryValue}>{summary.explicitMappings}</span>
          <span className={styles.summaryHint}>Exam to opportunity</span>
        </div>
        <div className={styles.summaryCell}>
          <span className={styles.summaryLabel}>Pending Review</span>
          <span className={styles.summaryValue}>{summary.pendingReviewCount}</span>
          <span className={styles.summaryHint}>Awaiting publication</span>
        </div>
      </section>

      {/* Truthfulness Guardrail Bar */}
      <div className={styles.guardrailBar} role="note">
        <ShieldAlert size={18} className={styles.guardrailIcon} aria-hidden="true" />
        <span>
          <strong>Editorial Integrity Rules:</strong> Keep <strong>TCS iON NQT</strong> strictly
          separate from direct <strong>TCS</strong> recruitment, keep{' '}
          <strong>Google Summer of Code (GSoC)</strong> distinct from Google employment, never
          equate an exam qualification with guaranteed selection, and never infer future cycle dates
          from past editions.
        </span>
      </div>

      {/* Status & Error Banners */}
      {actionBanner && (
        <div
          role="status"
          className={`${styles.statusBanner} ${
            actionBanner.type === 'error' ? styles.bannerError : styles.bannerInfo
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() => setActionBanner(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {loadError && (
        <div role="alert" className={`${styles.statusBanner} ${styles.bannerError}`}>
          <span>{loadError}</span>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => void loadWorkspace()}
          >
            Retry
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className={styles.tabsBar}>
        <div
          className={styles.tabList}
          role="tablist"
          aria-label="Program and Exam Studio views"
          onKeyDown={(e) => {
            const order: Array<'programs' | 'exams' | 'mappings' | 'audit'> = [
              'programs',
              'exams',
              'mappings',
              'audit',
            ];
            const idx = order.indexOf(activeTab);
            if (idx < 0) return;
            let nextIdx: number | null = null;
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = order.length - 1;
            if (nextIdx === null) return;
            e.preventDefault();
            setActiveTab(order[nextIdx]);
            const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons[nextIdx]?.focus();
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'programs'}
            tabIndex={activeTab === 'programs' ? 0 : -1}
            className={`${styles.tabButton} ${
              activeTab === 'programs' ? styles.tabButtonActive : ''
            }`}
            onClick={() => setActiveTab('programs')}
          >
            <BookOpen size={15} aria-hidden="true" />
            Program Library
            <span className={styles.tabCount}>({programs.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'exams'}
            tabIndex={activeTab === 'exams' ? 0 : -1}
            className={`${styles.tabButton} ${
              activeTab === 'exams' ? styles.tabButtonActive : ''
            }`}
            onClick={() => setActiveTab('exams')}
          >
            <Award size={15} aria-hidden="true" />
            Examinations Library
            <span className={styles.tabCount}>({exams.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mappings'}
            tabIndex={activeTab === 'mappings' ? 0 : -1}
            className={`${styles.tabButton} ${
              activeTab === 'mappings' ? styles.tabButtonActive : ''
            }`}
            onClick={() => setActiveTab('mappings')}
          >
            <Link2 size={15} aria-hidden="true" />
            Explicit Mappings
            <span className={styles.tabCount}>({allMappings.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audit'}
            tabIndex={activeTab === 'audit' ? 0 : -1}
            className={`${styles.tabButton} ${
              activeTab === 'audit' ? styles.tabButtonActive : ''
            }`}
            onClick={() => setActiveTab('audit')}
          >
            <History size={15} aria-hidden="true" />
            Revision &amp; Audit Trail
            <span className={styles.tabCount}>({auditLogs.length})</span>
          </button>
        </div>
      </div>

      {/* Loading State */}
      {loading ? (
        <div className={styles.emptyPanel} role="status">
          <RefreshCw size={22} className="animate-spin text-[var(--sw-accent)]" aria-hidden="true" />
          <p className={styles.emptyTitle}>Loading authoritative records</p>
          <p className={styles.emptyBody}>
            Fetching recurring programs, application cycles, examination definitions, and revision
            history from Firestore.
          </p>
        </div>
      ) : (
        <>
          {/* TAB 1: PROGRAM LIBRARY */}
          {activeTab === 'programs' && (
            <>
              <div className={styles.toolbar}>
                <div className={styles.searchWrap}>
                  <Search size={15} className={styles.searchIcon} aria-hidden="true" />
                  <input
                    className={`${styles.input} ${styles.searchInput}`}
                    value={progQuery}
                    onChange={(e) => setProgQuery(e.target.value)}
                    placeholder="Search recurring programs, organizations, or aliases..."
                    aria-label="Search managed recurring programs"
                  />
                </div>
                <select
                  className={styles.select}
                  value={progHub}
                  onChange={(e) => setProgHub(e.target.value as CareerHubId | 'all')}
                  aria-label="Filter programs by career hub"
                >
                  <option value="all">All Career Hubs</option>
                  {HUB_OPTIONS.map((hubId) => (
                    <option key={hubId} value={hubId}>
                      {CAREER_HUBS[hubId].title}
                    </option>
                  ))}
                </select>
                <select
                  className={styles.select}
                  value={progLifecycle}
                  onChange={(e) =>
                    setProgLifecycle(e.target.value as ProgramExamLifecycleStatus | 'all')
                  }
                  aria-label="Filter programs by status"
                >
                  <option value="all">All Statuses</option>
                  {Object.entries(PROGRAM_EXAM_LIFECYCLE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  className={styles.select}
                  value={progSort}
                  onChange={(e) =>
                    setProgSort(e.target.value as 'updated_desc' | 'name_asc' | 'cycles_desc')
                  }
                  aria-label="Sort programs"
                >
                  <option value="updated_desc">Recently Updated</option>
                  <option value="name_asc">Name (A to Z)</option>
                  <option value="cycles_desc">Most Recorded Cycles</option>
                </select>
              </div>

              {filteredPrograms.length === 0 ? (
                <div className={styles.emptyPanel}>
                  <p className={styles.emptyTitle}>
                    {programs.length === 0
                      ? 'No Firestore-managed recurring programs yet'
                      : 'No programs match the selected filters'}
                  </p>
                  <p className={styles.emptyBody}>
                    Create a new recurring program or adopt any canonical directory entry below to
                    attach explicit application cycles, evidence citations, and revision tracking.
                  </p>
                </div>
              ) : (
                <div className={styles.cardsGrid}>
                  {filteredPrograms.map((prog) => (
                    <article key={prog.id} className={styles.entityCard}>
                      <div className="space-y-3">
                        <div className={styles.entityCardHead}>
                          <ProgramExamEntityArtwork
                            kind="program"
                            className={styles.entityGlyph}
                          />
                          <div className={styles.entityIdentity}>
                            <div className={styles.entityTitleRow}>
                              <h3 className={styles.entityTitle}>{prog.name}</h3>
                              <span
                                className={`${styles.statusDot} ${lifecycleStatusClass(
                                  prog.lifecycleStatus
                                )}`}
                              >
                                {PROGRAM_EXAM_LIFECYCLE_LABELS[prog.lifecycleStatus]}
                              </span>
                            </div>
                            <p className={styles.entityOrg}>
                              {prog.organization} · {CAREER_HUBS[prog.hub]?.title || prog.hub}
                            </p>
                          </div>
                        </div>

                        <p className={styles.entitySummary}>{prog.overview}</p>

                        <div className={styles.metaInline}>
                          <span>
                            <CalendarDays size={13} className="inline mr-1" aria-hidden="true" />
                            <strong>{prog.cycles.length}</strong> explicit cycle(s)
                          </span>
                          {prog.programCondition && (
                            <span>
                              Availability:{' '}
                              <strong>
                                {PROGRAM_CONDITION_META[prog.programCondition]?.label ||
                                  prog.programCondition}
                              </strong>
                            </span>
                          )}
                          {prog.outcomeClassification && (
                            <span>
                              Type:{' '}
                              <strong>
                                {OUTCOME_CLASSIFICATION_LABELS[prog.outcomeClassification] ||
                                  prog.outcomeClassification}
                              </strong>
                            </span>
                          )}
                          <span>
                            Verification:{' '}
                            <strong>
                              {PROGRAM_EXAM_VERIFICATION_LABELS[prog.verificationStatus]}
                            </strong>
                          </span>
                          <span>
                            Rev <strong>v{prog.revisionCount}</strong>
                          </span>
                        </div>
                      </div>

                      <div className={styles.entityFooter}>
                        <a
                          href={prog.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.ghostBtn}
                        >
                          Official portal
                          <ExternalLink size={13} aria-hidden="true" />
                        </a>
                        <div className={styles.entityActions}>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            onClick={() => {
                              setSaveError(null);
                              setSaveFieldErrors({});
                              setEditorMode({ kind: 'program', record: prog });
                            }}
                          >
                            <Edit3 size={13} aria-hidden="true" />
                            {canEdit ? 'Edit & Cycles' : 'Inspect'}
                          </button>
                          {canPublish && prog.lifecycleStatus !== 'published' && (
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              disabled={busyId === prog.id}
                              onClick={() =>
                                void handleTransitionProgram(
                                  prog.id,
                                  'published',
                                  'Published from Program Library'
                                )
                              }
                            >
                              <CheckCircle2 size={13} aria-hidden="true" />
                              Publish
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {/* Canonical Directory Baseline Adoption Shelf */}
              {unadoptedCanonicalPrograms.length > 0 && (
                <section className={styles.baselineShelf} aria-label="Canonical program baseline">
                  <div className={styles.baselineHeader}>
                    <div>
                      <h3 className={styles.baselineTitle}>
                        Canonical Directory Baseline ({unadoptedCanonicalPrograms.length} available
                        to onboard)
                      </h3>
                      <p className={styles.panelSub}>
                        These expanded baseline program guides are reference blueprints separate from
                        live actionable openings. Adopt individual entries or idempotently onboard
                        missing guides as Draft records without overwriting existing edits or
                        auto-publishing future cycles.
                      </p>
                    </div>
                    {canEdit && unadoptedCanonicalPrograms.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {filteredBaselinePrograms.length > 0 &&
                          filteredBaselinePrograms.length < unadoptedCanonicalPrograms.length && (
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              disabled={busyId === 'onboard-batch-programs'}
                              onClick={() =>
                                void handleOnboardFilteredBaseline(
                                  filteredBaselinePrograms.map((p) => p.slug)
                                )
                              }
                            >
                              <Plus size={14} aria-hidden="true" />
                              {busyId === 'onboard-batch-programs'
                                ? 'Onboarding...'
                                : `Onboard Filtered (${filteredBaselinePrograms.length})`}
                            </button>
                          )}
                        <button
                          type="button"
                          className={styles.primaryBtn}
                          disabled={busyId === 'onboard-batch-programs'}
                          onClick={() =>
                            void handleOnboardFilteredBaseline(
                              unadoptedCanonicalPrograms.map((p) => p.slug)
                            )
                          }
                        >
                          <Plus size={14} aria-hidden="true" />
                          {busyId === 'onboard-batch-programs'
                            ? 'Onboarding...'
                            : `Onboard All Missing (${unadoptedCanonicalPrograms.length})`}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className={styles.toolbar}>
                    <div className={styles.searchWrap}>
                      <Search size={15} className={styles.searchIcon} aria-hidden="true" />
                      <input
                        className={`${styles.input} ${styles.searchInput}`}
                        value={baselineQuery}
                        onChange={(e) => setBaselineQuery(e.target.value)}
                        placeholder="Filter canonical baseline by program or organization..."
                        aria-label="Filter canonical baseline programs"
                      />
                    </div>
                    <select
                      className={styles.select}
                      value={baselineHub}
                      onChange={(e) => setBaselineHub(e.target.value as CareerHubId | 'all')}
                      aria-label="Filter canonical baseline by career hub"
                    >
                      <option value="all">All Career Hubs ({unadoptedCanonicalPrograms.length})</option>
                      {HUB_OPTIONS.map((hubId) => (
                        <option key={hubId} value={hubId}>
                          {CAREER_HUBS[hubId].title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.baselineGrid}>
                    {filteredBaselinePrograms.map((item) => (
                      <div key={item.slug} className={styles.baselineItem}>
                        <div className={styles.baselineItemText}>
                          <span className={styles.baselineItemName}>{item.name}</span>
                          <span className={styles.baselineItemMeta}>
                            {item.organization} · {item.categoryLabel}
                            {item.programCondition
                              ? ` · ${PROGRAM_CONDITION_META[item.programCondition].label}`
                              : ''}
                          </span>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={busyId === `adopt-prog-${item.slug}`}
                            onClick={() => void handleAdoptCanonicalProgram(item.slug)}
                          >
                            {busyId === `adopt-prog-${item.slug}` ? 'Adopting...' : 'Adopt'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* TAB 2: EXAMINATIONS LIBRARY */}
          {activeTab === 'exams' && (
            <>
              <div className={styles.toolbar}>
                <div className={styles.searchWrap}>
                  <Search size={15} className={styles.searchIcon} aria-hidden="true" />
                  <input
                    className={`${styles.input} ${styles.searchInput}`}
                    value={examQuery}
                    onChange={(e) => setExamQuery(e.target.value)}
                    placeholder="Search examinations, conducting bodies, papers, or aliases..."
                    aria-label="Search managed examinations"
                  />
                </div>
                <select
                  className={styles.select}
                  value={examCategory}
                  onChange={(e) =>
                    setExamCategory(e.target.value as ExamDefinitionCategory | 'all')
                  }
                  aria-label="Filter examinations by category"
                >
                  <option value="all">All Categories</option>
                  {Object.entries(EXAM_CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  className={styles.select}
                  value={examLifecycle}
                  onChange={(e) =>
                    setExamLifecycle(e.target.value as ProgramExamLifecycleStatus | 'all')
                  }
                  aria-label="Filter examinations by status"
                >
                  <option value="all">All Statuses</option>
                  {Object.entries(PROGRAM_EXAM_LIFECYCLE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <select
                  className={styles.select}
                  value={examSort}
                  onChange={(e) =>
                    setExamSort(e.target.value as 'updated_desc' | 'name_asc' | 'mappings_desc')
                  }
                  aria-label="Sort examinations"
                >
                  <option value="updated_desc">Recently Updated</option>
                  <option value="name_asc">Name (A to Z)</option>
                  <option value="mappings_desc">Most Explicit Mappings</option>
                </select>
              </div>

              {filteredExams.length === 0 ? (
                <div className={styles.emptyPanel}>
                  <p className={styles.emptyTitle}>
                    {exams.length === 0
                      ? 'No Firestore-managed examination definitions yet'
                      : 'No examinations match the selected filters'}
                  </p>
                  <p className={styles.emptyBody}>
                    Create a new examination definition or adopt any canonical Exam Passport preset
                    below to record official papers, score validity, and explicit opportunity
                    mappings.
                  </p>
                </div>
              ) : (
                <div className={styles.cardsGrid}>
                  {filteredExams.map((exam) => (
                    <article key={exam.id} className={styles.entityCard}>
                      <div className="space-y-3">
                        <div className={styles.entityCardHead}>
                          <ProgramExamEntityArtwork
                            kind={exam.category}
                            className={styles.entityGlyph}
                          />
                          <div className={styles.entityIdentity}>
                            <div className={styles.entityTitleRow}>
                              <h3 className={styles.entityTitle}>{exam.officialName}</h3>
                              <span
                                className={`${styles.statusDot} ${lifecycleStatusClass(
                                  exam.lifecycleStatus
                                )}`}
                              >
                                {PROGRAM_EXAM_LIFECYCLE_LABELS[exam.lifecycleStatus]}
                              </span>
                            </div>
                            <p className={styles.entityOrg}>
                              {exam.conductingBody} · {EXAM_CATEGORY_LABELS[exam.category]}
                            </p>
                          </div>
                        </div>

                        <p className={styles.entitySummary}>{exam.subtitle}</p>

                        <div className={styles.metaInline}>
                          <span>
                            Papers: <strong>{exam.papers.length || 'Unlisted'}</strong>
                          </span>
                          <span>
                            Validity: <strong>{exam.validityPeriod}</strong>
                          </span>
                          <span>
                            Mappings: <strong>{exam.explicitMappings.length}</strong>
                          </span>
                          <span>
                            Rev <strong>v{exam.revisionCount}</strong>
                          </span>
                        </div>
                      </div>

                      <div className={styles.entityFooter}>
                        <a
                          href={exam.officialWebsiteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.ghostBtn}
                        >
                          Official portal
                          <ExternalLink size={13} aria-hidden="true" />
                        </a>
                        <div className={styles.entityActions}>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            onClick={() => {
                              setSaveError(null);
                              setSaveFieldErrors({});
                              setEditorMode({ kind: 'exam', record: exam });
                            }}
                          >
                            <Edit3 size={13} aria-hidden="true" />
                            {canEdit ? 'Edit & Mappings' : 'Inspect'}
                          </button>
                          {canPublish && exam.lifecycleStatus !== 'published' && (
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              disabled={busyId === exam.id}
                              onClick={() =>
                                void handleTransitionExam(
                                  exam.id,
                                  'published',
                                  'Published from Examinations Library'
                                )
                              }
                            >
                              <CheckCircle2 size={13} aria-hidden="true" />
                              Publish
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {/* Canonical Exam Passport Baseline Shelf */}
              {unadoptedCanonicalExams.length > 0 && (
                <section className={styles.baselineShelf} aria-label="Canonical exam presets">
                  <div className={styles.baselineHeader}>
                    <div>
                      <h3 className={styles.baselineTitle}>
                        Canonical Exam Passport Baseline ({unadoptedCanonicalExams.length} available
                        to adopt)
                      </h3>
                      <p className={styles.panelSub}>
                        Adopt individual Exam Passport presets or idempotently onboard all missing
                        definitions into Firestore as Draft records to manage official paper codes,
                        qualification years, supporting evidence, and explicit opportunity mappings.
                      </p>
                    </div>
                    {canEdit && unadoptedCanonicalExams.length > 0 && (
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        disabled={busyId === 'onboard-batch-exams'}
                        onClick={() =>
                          void handleOnboardAllCanonicalExams(
                            unadoptedCanonicalExams.map((e) => e.exam)
                          )
                        }
                      >
                        <Plus size={14} aria-hidden="true" />
                        {busyId === 'onboard-batch-exams'
                          ? 'Onboarding...'
                          : `Onboard All Missing Exams (${unadoptedCanonicalExams.length})`}
                      </button>
                    )}
                  </div>
                  <div className={styles.baselineGrid}>
                    {unadoptedCanonicalExams.map((item) => (
                      <div key={item.exam} className={styles.baselineItem}>
                        <div className={styles.baselineItemText}>
                          <span className={styles.baselineItemName}>{item.exam}</span>
                          <span className={styles.baselineItemMeta}>
                            {item.badge} · {EXAM_CATEGORY_LABELS[item.category]}
                          </span>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={busyId === `adopt-exam-${item.exam}`}
                            onClick={() => void handleAdoptCanonicalExam(item.exam)}
                          >
                            {busyId === `adopt-exam-${item.exam}` ? 'Adopting...' : 'Adopt'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* TAB 3: EXPLICIT MAPPINGS MATRIX */}
          {activeTab === 'mappings' && (
            <>
              {allMappings.length === 0 ? (
                <div className={styles.emptyPanel}>
                  <p className={styles.emptyTitle}>No explicit exam-to-opportunity mappings yet</p>
                  <p className={styles.emptyBody}>
                    Open any examination definition in the Examinations Library to explicitly link
                    official papers, career hubs, and verified opportunities with clear no-guarantee
                    notices.
                  </p>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setActiveTab('exams')}
                  >
                    Go to Examinations Library
                  </button>
                </div>
              ) : (
                <div className={styles.mappingGrid}>
                  {allMappings.map(({ exam, mapping }) => (
                    <article key={`${exam.id}-${mapping.id}`} className={styles.entityCard}>
                      <div className="space-y-2.5">
                        <div className={styles.entityTitleRow}>
                          <h3 className={styles.entityTitle}>{mapping.label}</h3>
                          <span
                            className={`${styles.statusDot} ${lifecycleStatusClass(
                              exam.lifecycleStatus
                            )}`}
                          >
                            {PROGRAM_EXAM_LIFECYCLE_LABELS[exam.lifecycleStatus]}
                          </span>
                        </div>
                        <p className={styles.entityOrg}>
                          Exam: <strong>{exam.officialName}</strong> · Target Hub:{' '}
                          <strong>
                            {CAREER_HUBS[mapping.careerHubId]?.title || mapping.careerHubId}
                          </strong>
                        </p>
                        <p className={styles.entitySummary}>{mapping.qualificationSummary}</p>

                        <div className={styles.metaInline}>
                          {mapping.requiredPapers.length > 0 && (
                            <span>
                              Papers: <strong>{mapping.requiredPapers.join(', ')}</strong>
                            </span>
                          )}
                          {mapping.minScoreNote && (
                            <span>
                              Score note: <strong>{mapping.minScoreNote}</strong>
                            </span>
                          )}
                          <span>
                            Linked opportunities:{' '}
                            <strong>{mapping.opportunityIds.length}</strong>
                          </span>
                        </div>

                        {mapping.opportunityIds.length > 0 && (
                          <div className={styles.timelineList}>
                            {mapping.opportunityIds.slice(0, 4).map((oppId) => {
                              const opp = oppById.get(oppId);
                              return (
                                <div key={oppId} className={styles.timelineRow}>
                                  <span className={styles.timelineActor}>
                                    {opp ? `${opp.title} (${opp.organization})` : oppId}
                                  </span>
                                  {opp && (
                                    <span className={styles.timelineTime}>
                                      {opp.category} · Deadline: {opp.deadline}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <p className={styles.fieldHint}>{mapping.noGuaranteeNotice}</p>
                      </div>

                      <div className={styles.entityFooter}>
                        <span className={styles.fieldHint}>ID: {mapping.id}</span>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => {
                            setSaveError(null);
                            setSaveFieldErrors({});
                            setEditorMode({ kind: 'exam', record: exam });
                          }}
                        >
                          <Edit3 size={13} aria-hidden="true" />
                          Edit Exam Mappings
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}

          {/* TAB 4: REVISION & AUDIT TRAIL */}
          {activeTab === 'audit' && (
            <section className={styles.panel}>
              <div className={styles.panelHeader}>
                <div>
                  <h2 className={styles.panelTitle}>
                    Immutable Program &amp; Examination Audit Log
                  </h2>
                  <p className={styles.panelSub}>
                    Server-recorded administrative actions persisted in /adminAuditLogs. No entries
                    are fabricated or stored only in the browser.
                  </p>
                </div>
              </div>

              {auditLogs.length === 0 ? (
                <div className={styles.emptyPanel}>
                  <p className={styles.emptyTitle}>No program or exam audit entries recorded yet</p>
                  <p className={styles.emptyBody}>
                    Creating, adopting, editing, publishing, or archiving any recurring program or
                    examination definition automatically writes an immutable record here.
                  </p>
                </div>
              ) : (
                <div className={styles.timelineList}>
                  {auditLogs.map((ev) => (
                    <div key={ev.id} className={styles.timelineRow}>
                      <div className={styles.timelineTop}>
                        <span className={styles.timelineActor}>
                          {ev.action.replace(/_/g, ' ')} · {ev.targetLabel}
                        </span>
                        <span className={styles.timelineTime}>
                          {ev.timestamp ? ev.timestamp.slice(0, 19).replace('T', ' ') : ''}
                        </span>
                      </div>
                      <p className={styles.timelineSummary}>
                        By <strong>{ev.actorEmail}</strong> ({ev.actorRole})
                        {ev.previousState || ev.newState
                          ? ` · State: ${ev.previousState || 'none'} -> ${ev.newState || 'updated'}`
                          : ''}
                        {ev.reason ? ` · ${ev.reason}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
