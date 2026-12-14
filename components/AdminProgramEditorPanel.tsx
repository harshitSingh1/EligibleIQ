'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  History,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { CAREER_HUBS, type CareerHubId } from '@/lib/discovery/career-hubs';
import {
  OUTCOME_CLASSIFICATION_LABELS,
  PROGRAM_CONDITION_META,
  STUDENT_STAGE_LABELS,
  type ProgramCondition,
  type ProgramOutcomeClassification,
  type StudentStageTag,
} from '@/lib/discovery/program-directory';
import {
  PROGRAM_EXAM_LIFECYCLE_LABELS,
  PROGRAM_EXAM_VERIFICATION_LABELS,
  normalizeSlug,
  validateProgramInput,
  type AuthoritativeProgramRecord,
  type ProgramApplicationCycle,
  type ProgramExamLifecycleStatus,
  type ProgramExamVerificationStatus,
  type ProgramUpsertInput,
} from '@/lib/programs-exams/types';
import styles from './AdminD06ProgramExamStudio.module.css';

interface AdminProgramEditorPanelProps {
  initialRecord: AuthoritativeProgramRecord | null;
  canEdit: boolean;
  canPublish: boolean;
  canArchive: boolean;
  isSaving: boolean;
  serverError: string | null;
  serverFieldErrors?: Record<string, string>;
  onCancel: () => void;
  onSave: (input: ProgramUpsertInput) => Promise<void>;
  onTransitionLifecycle?: (
    programId: string,
    target: ProgramExamLifecycleStatus,
    reason?: string
  ) => Promise<void>;
}

const HUB_OPTIONS = Object.keys(CAREER_HUBS) as CareerHubId[];

function splitCsv(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function AdminProgramEditorPanel({
  initialRecord,
  canEdit,
  canPublish,
  canArchive,
  isSaving,
  serverError,
  serverFieldErrors = {},
  onCancel,
  onSave,
  onTransitionLifecycle,
}: AdminProgramEditorPanelProps) {
  const [name, setName] = useState(initialRecord?.name || '');
  const [slug, setSlug] = useState(initialRecord?.slug || '');
  const [organization, setOrganization] = useState(initialRecord?.organization || '');
  const [url, setUrl] = useState(initialRecord?.url || '');
  const [hub, setHub] = useState<CareerHubId>(initialRecord?.hub || 'open-source');
  const [categoryLabel, setCategoryLabel] = useState(initialRecord?.categoryLabel || '');
  const [formatNote, setFormatNote] = useState(initialRecord?.formatNote || '');
  const [overview, setOverview] = useState(initialRecord?.overview || '');
  const [aliasesText, setAliasesText] = useState((initialRecord?.aliases || []).join(', '));
  const [preparationText, setPreparationText] = useState(
    (initialRecord?.preparation || []).join('\n')
  );
  const [stepDetails, setStepDetails] = useState<Array<{ _key: string; label: string; detail: string }>>(
    initialRecord?.stepDetails?.length
      ? initialRecord.stepDetails.map((s, idx) => ({ ...s, _key: `step-${idx}-${s.label}` }))
      : []
  );
  const [resources, setResources] = useState<Array<{ _key: string; label: string; url: string; note: string }>>(
    initialRecord?.resources?.length
      ? initialRecord.resources.map((r, idx) => ({ ...r, _key: `res-${idx}-${r.url}` }))
      : []
  );
  const [cycles, setCycles] = useState<ProgramApplicationCycle[]>(
    initialRecord?.cycles?.length ? initialRecord.cycles.map((c) => ({ ...c })) : []
  );
  const [verificationStatus, setVerificationStatus] = useState<ProgramExamVerificationStatus>(
    initialRecord?.verificationStatus || 'needs_review'
  );
  const [supportingEvidence, setSupportingEvidence] = useState(
    initialRecord?.supportingEvidence || ''
  );
  const [programCondition, setProgramCondition] = useState<ProgramCondition>(
    initialRecord?.programCondition || 'seasonal_reference'
  );
  const [outcomeClassification, setOutcomeClassification] = useState<ProgramOutcomeClassification>(
    initialRecord?.outcomeClassification || 'research_internship'
  );
  const [geography, setGeography] = useState<'India' | 'International' | 'Global / Remote'>(
    initialRecord?.geography || 'India'
  );
  const [eligibilityStages, setEligibilityStages] = useState<StudentStageTag[]>(
    initialRecord?.eligibilityInfo?.stages ? [...initialRecord.eligibilityInfo.stages] : []
  );
  const [eligibilityDegreesText, setEligibilityDegreesText] = useState(
    (initialRecord?.eligibilityInfo?.degrees || []).join(', ')
  );
  const [eligibilitySummary, setEligibilitySummary] = useState(
    initialRecord?.eligibilityInfo?.summary || ''
  );
  const [qualificationExamKey, setQualificationExamKey] = useState(
    initialRecord?.qualificationRelationship?.examKey || ''
  );
  const [qualificationDistinctionNote, setQualificationDistinctionNote] = useState(
    initialRecord?.qualificationRelationship?.distinctionNote || ''
  );
  const [qualificationAcceptanceScope, setQualificationAcceptanceScope] = useState(
    initialRecord?.qualificationRelationship?.acceptanceScope || ''
  );
  const [changeReason, setChangeReason] = useState('');
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});

  const mergedErrors = useMemo(
    () => ({ ...localErrors, ...serverFieldErrors }),
    [localErrors, serverFieldErrors]
  );

  const previewSlug = initialRecord
    ? initialRecord.slug
    : normalizeSlug(slug || name, 'program');

  const toggleEligibilityStage = (stage: StudentStageTag) => {
    setEligibilityStages((prev) =>
      prev.includes(stage) ? prev.filter((item) => item !== stage) : [...prev, stage]
    );
  };

  const buildInput = (targetLifecycle: ProgramExamLifecycleStatus): ProgramUpsertInput => {
    const degrees = splitCsv(eligibilityDegreesText);
    const hasEligibility =
      eligibilityStages.length > 0 || degrees.length > 0 || eligibilitySummary.trim().length > 0;
    const hasQualification =
      qualificationExamKey.trim().length > 0 ||
      qualificationDistinctionNote.trim().length > 0 ||
      qualificationAcceptanceScope.trim().length > 0;

    return {
      id: initialRecord?.id,
      slug: initialRecord ? initialRecord.slug : slug || normalizeSlug(name, 'program'),
      name,
      organization,
      url,
      hub,
      categoryLabel,
      formatNote,
      overview,
      aliases: splitCsv(aliasesText),
      preparation: splitLines(preparationText),
      stepDetails: stepDetails.map(({ label, detail }) => ({ label, detail })),
      resources: resources.map(({ label, url: resUrl, note }) => ({ label, url: resUrl, note })),
      cycles,
      supportingEvidence,
      programCondition,
      outcomeClassification,
      geography,
      ...(hasEligibility
        ? {
            eligibilityInfo: {
              stages: eligibilityStages,
              stageLabels: eligibilityStages.map((s) => STUDENT_STAGE_LABELS[s]),
              degrees,
              summary:
                eligibilitySummary.trim() ||
                'Verify exact batch, CGPA, and degree rules in the official program guidelines.',
              ...(initialRecord?.eligibilityInfo?.note
                ? { note: initialRecord.eligibilityInfo.note }
                : {}),
            },
          }
        : {}),
      ...(hasQualification
        ? {
            qualificationRelationship: {
              ...(qualificationExamKey.trim() ? { examKey: qualificationExamKey.trim() } : {}),
              distinctionNote:
                qualificationDistinctionNote.trim() ||
                'Exam qualification enables eligibility or shortlisting only and does not guarantee offers.',
              acceptanceScope:
                qualificationAcceptanceScope.trim() || 'Participating organizations per official notice.',
            },
          }
        : {}),
      ...(initialRecord?.possibleOutcomes?.length
        ? { possibleOutcomes: [...initialRecord.possibleOutcomes] }
        : {}),
      ...(initialRecord?.historicalGuidance
        ? { historicalGuidance: initialRecord.historicalGuidance }
        : {}),
      ...(initialRecord?.sourceProvenance
        ? { sourceProvenance: initialRecord.sourceProvenance }
        : {}),
      verificationStatus,
      lifecycleStatus: targetLifecycle,
      canonicalBaselineSlug: initialRecord?.canonicalBaselineSlug,
      changeReason: changeReason.trim() || undefined,
    };
  };

  const handleSubmit = async (targetLifecycle: ProgramExamLifecycleStatus) => {
    const payload = buildInput(targetLifecycle);
    const check = validateProgramInput(payload, {
      requirePublicationReadiness: targetLifecycle === 'published',
    });
    if (!check.valid) {
      setLocalErrors(check.errors);
      return;
    }
    setLocalErrors({});
    await onSave(payload);
  };

  const addCycle = () => {
    setCycles((prev) => [
      ...prev,
      {
        id: `cyc-${Date.now().toString(36)}`,
        cycleLabel: '',
        openingDate: '',
        deadline: '',
        assessmentDate: '',
        applicationUrl: url || '',
        verificationStatus: 'needs_review',
        evidenceNote: '',
        notes: '',
        recordedAt: new Date().toISOString(),
      },
    ]);
  };

  const updateCycle = (index: number, patch: Partial<ProgramApplicationCycle>) => {
    setCycles((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const removeCycle = (index: number) => {
    setCycles((prev) => prev.filter((_, i) => i !== index));
  };

  const addStep = () => {
    setStepDetails((prev) => [
      ...prev,
      { _key: `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, label: '', detail: '' },
    ]);
  };

  const updateStep = (index: number, patch: Partial<{ label: string; detail: string }>) => {
    setStepDetails((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };

  const removeStep = (index: number) => {
    setStepDetails((prev) => prev.filter((_, i) => i !== index));
  };

  const addResource = () => {
    setResources((prev) => [
      ...prev,
      { _key: `res-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, label: '', url: '', note: '' },
    ]);
  };

  const updateResource = (
    index: number,
    patch: Partial<{ label: string; url: string; note: string }>
  ) => {
    setResources((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const removeResource = (index: number) => {
    setResources((prev) => prev.filter((_, i) => i !== index));
  };

  return (
    <div className={styles.studioRoot} data-testid="admin-program-editor">
      <div className={styles.panelHeader}>
        <div>
          <button type="button" className={styles.ghostBtn} onClick={onCancel}>
            <ArrowLeft size={15} aria-hidden="true" />
            Back to Program Library
          </button>
          <h2 className={styles.heroTitle}>
            {initialRecord ? `Edit Program: ${initialRecord.name}` : 'Create Recurring Program'}
          </h2>
          <p className={styles.panelSub}>
            Stable ID: <strong>{initialRecord?.id || `prog-${previewSlug}`}</strong> · Public
            route: <strong>/programs/{previewSlug}</strong>
          </p>
        </div>
      </div>

      {(serverError || mergedErrors.guardrail) && (
        <div className={`${styles.statusBanner} ${styles.bannerError}`} role="alert">
          <span>{mergedErrors.guardrail || serverError}</span>
        </div>
      )}

      <div className={styles.editorShell}>
        <div className={styles.editorMain}>
          {/* Section 1: Core Identity */}
          <section className={styles.panel} aria-labelledby="prog-identity-heading">
            <div className={styles.panelHeader}>
              <div>
                <h3 id="prog-identity-heading" className={styles.panelTitle}>
                  Official Identity &amp; Directory Metadata
                </h3>
                <p className={styles.panelSub}>
                  Keep program naming, conducting organization, and format descriptions strictly
                  factual. Never describe GSoC as Google employment or TCS iON NQT as direct TCS
                  hiring.
                </p>
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div className={styles.fieldGroup}>
                <label htmlFor="prog-name" className={styles.fieldLabel}>
                  Program Name *
                </label>
                <input
                  id="prog-name"
                  className={styles.input}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., Google Summer of Code (GSoC)"
                />
                {mergedErrors.name && <p className={styles.fieldError}>{mergedErrors.name}</p>}
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-org" className={styles.fieldLabel}>
                  Official Organization *
                </label>
                <input
                  id="prog-org"
                  className={styles.input}
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., Google Open Source"
                />
                {mergedErrors.organization && (
                  <p className={styles.fieldError}>{mergedErrors.organization}</p>
                )}
              </div>
            </div>

            <div className={styles.fieldGridThree}>
              <div className={styles.fieldGroup}>
                <label htmlFor="prog-slug" className={styles.fieldLabel}>
                  Stable Slug {initialRecord ? '(Locked)' : ''}
                </label>
                <input
                  id="prog-slug"
                  className={styles.input}
                  value={initialRecord ? initialRecord.slug : slug}
                  onChange={(e) => setSlug(e.target.value)}
                  disabled={!canEdit || Boolean(initialRecord)}
                  placeholder="auto-generated-from-name"
                />
                {mergedErrors.slug && <p className={styles.fieldError}>{mergedErrors.slug}</p>}
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-hub" className={styles.fieldLabel}>
                  Career Hub *
                </label>
                <select
                  id="prog-hub"
                  className={styles.select}
                  value={hub}
                  onChange={(e) => setHub(e.target.value as CareerHubId)}
                  disabled={!canEdit}
                >
                  {HUB_OPTIONS.map((hubId) => (
                    <option key={hubId} value={hubId}>
                      {CAREER_HUBS[hubId].title}
                    </option>
                  ))}
                </select>
                {mergedErrors.hub && <p className={styles.fieldError}>{mergedErrors.hub}</p>}
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-category-label" className={styles.fieldLabel}>
                  Category Label *
                </label>
                <input
                  id="prog-category-label"
                  className={styles.input}
                  value={categoryLabel}
                  onChange={(e) => setCategoryLabel(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., Open-source mentorship"
                />
                {mergedErrors.categoryLabel && (
                  <p className={styles.fieldError}>{mergedErrors.categoryLabel}</p>
                )}
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div className={styles.fieldGroup}>
                <label htmlFor="prog-url" className={styles.fieldLabel}>
                  Official Website URL (HTTPS) *
                </label>
                <input
                  id="prog-url"
                  type="url"
                  className={styles.input}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={!canEdit}
                  placeholder="https://summerofcode.withgoogle.com/"
                />
                {mergedErrors.url && <p className={styles.fieldError}>{mergedErrors.url}</p>}
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-aliases" className={styles.fieldLabel}>
                  Search Aliases (Comma-separated)
                </label>
                <input
                  id="prog-aliases"
                  className={styles.input}
                  value={aliasesText}
                  onChange={(e) => setAliasesText(e.target.value)}
                  disabled={!canEdit}
                  placeholder="gsoc, google summer of code"
                />
              </div>
            </div>

            <div className={styles.fieldGroup}>
              <label htmlFor="prog-format" className={styles.fieldLabel}>
                Format &amp; Distinction Note *
              </label>
              <input
                id="prog-format"
                className={styles.input}
                value={formatNote}
                onChange={(e) => setFormatNote(e.target.value)}
                disabled={!canEdit}
                placeholder="e.g., Global mentorship with open-source organizations (not Google employment)"
              />
              {mergedErrors.formatNote && (
                <p className={styles.fieldError}>{mergedErrors.formatNote}</p>
              )}
            </div>

            <div className={styles.fieldGroup}>
              <label htmlFor="prog-overview" className={styles.fieldLabel}>
                Program Overview *
              </label>
              <textarea
                id="prog-overview"
                className={styles.textarea}
                value={overview}
                onChange={(e) => setOverview(e.target.value)}
                disabled={!canEdit}
                placeholder="Describe who runs the program, how students participate, and key scope boundaries."
              />
              {mergedErrors.overview && (
                <p className={styles.fieldError}>{mergedErrors.overview}</p>
              )}
            </div>

            <div className={styles.fieldGridThree}>
              <div className={styles.fieldGroup}>
                <label htmlFor="prog-outcome" className={styles.fieldLabel}>
                  Outcome Classification
                </label>
                <select
                  id="prog-outcome"
                  className={styles.select}
                  value={outcomeClassification}
                  onChange={(e) =>
                    setOutcomeClassification(e.target.value as ProgramOutcomeClassification)
                  }
                  disabled={!canEdit}
                >
                  {Object.entries(OUTCOME_CLASSIFICATION_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-condition" className={styles.fieldLabel}>
                  Availability Condition
                </label>
                <select
                  id="prog-condition"
                  className={styles.select}
                  value={programCondition}
                  onChange={(e) => setProgramCondition(e.target.value as ProgramCondition)}
                  disabled={!canEdit}
                >
                  {Object.entries(PROGRAM_CONDITION_META).map(([k, meta]) => (
                    <option key={k} value={k}>
                      {meta.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-geography" className={styles.fieldLabel}>
                  Geography
                </label>
                <select
                  id="prog-geography"
                  className={styles.select}
                  value={geography}
                  onChange={(e) =>
                    setGeography(
                      e.target.value as 'India' | 'International' | 'Global / Remote'
                    )
                  }
                  disabled={!canEdit}
                >
                  <option value="India">India</option>
                  <option value="International">International</option>
                  <option value="Global / Remote">Global / Remote</option>
                </select>
              </div>
            </div>

            <div className={styles.fieldGroup}>
              <span className={styles.fieldLabel}>Eligible Academic Stages</span>
              <div className="flex flex-wrap gap-2">
                {(Object.entries(STUDENT_STAGE_LABELS) as Array<[StudentStageTag, string]>).map(
                  ([stageKey, stageLabel]) => {
                    const checked = eligibilityStages.includes(stageKey);
                    return (
                      <label
                        key={stageKey}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--pe-border)] px-2.5 py-1 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEligibilityStage(stageKey)}
                          disabled={!canEdit}
                        />
                        <span>{stageLabel}</span>
                      </label>
                    );
                  }
                )}
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div className={styles.fieldGroup}>
                <label htmlFor="prog-degrees" className={styles.fieldLabel}>
                  Eligible Degrees (Comma-separated)
                </label>
                <input
                  id="prog-degrees"
                  className={styles.input}
                  value={eligibilityDegreesText}
                  onChange={(e) => setEligibilityDegreesText(e.target.value)}
                  disabled={!canEdit}
                  placeholder="B.Tech / B.E., M.Tech, M.Sc."
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-elig-summary" className={styles.fieldLabel}>
                  Eligibility Summary Note
                </label>
                <input
                  id="prog-elig-summary"
                  className={styles.input}
                  value={eligibilitySummary}
                  onChange={(e) => setEligibilitySummary(e.target.value)}
                  disabled={!canEdit}
                  placeholder="Concise eligibility boundaries and verification reminder"
                />
              </div>
            </div>

            <div className={styles.fieldGridThree}>
              <div className={styles.fieldGroup}>
                <label htmlFor="prog-qual-exam" className={styles.fieldLabel}>
                  Linked Exam Key (Optional)
                </label>
                <input
                  id="prog-qual-exam"
                  className={styles.input}
                  value={qualificationExamKey}
                  onChange={(e) => setQualificationExamKey(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., GATE, TCS iON NQT, NPTEL"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-qual-scope" className={styles.fieldLabel}>
                  Qualification Acceptance Scope
                </label>
                <input
                  id="prog-qual-scope"
                  className={styles.input}
                  value={qualificationAcceptanceScope}
                  onChange={(e) => setQualificationAcceptanceScope(e.target.value)}
                  disabled={!canEdit}
                  placeholder="Who accepts or considers this qualification"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="prog-qual-note" className={styles.fieldLabel}>
                  Qualification Distinction Note
                </label>
                <input
                  id="prog-qual-note"
                  className={styles.input}
                  value={qualificationDistinctionNote}
                  onChange={(e) => setQualificationDistinctionNote(e.target.value)}
                  disabled={!canEdit}
                  placeholder="Distinguish exam score from direct job guarantee"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Explicit Application Cycles */}
          <section className={styles.panel} aria-labelledby="prog-cycles-heading">
            <div className={styles.panelHeader}>
              <div>
                <h3 id="prog-cycles-heading" className={styles.panelTitle}>
                  Explicitly Recorded Application Cycles ({cycles.length})
                </h3>
                <p className={styles.panelSub}>
                  Record each cycle independently with confirmed opening date, deadline, optional
                  assessment date, and official application link. Never infer upcoming dates from
                  previous cycles.
                </p>
              </div>
              {canEdit && (
                <button type="button" className={styles.secondaryBtn} onClick={addCycle}>
                  <Plus size={15} aria-hidden="true" />
                  Add Application Cycle
                </button>
              )}
            </div>

            {cycles.length === 0 ? (
              <div className={styles.subCard}>
                <span className={styles.fieldHint}>
                  No explicit cycles recorded yet. Leave empty when no official upcoming window has
                  been announced. The public directory will honestly show that dates are unconfirmed.
                </span>
              </div>
            ) : (
              cycles.map((cycle, index) => (
                <div key={cycle.id || index} className={styles.subCard}>
                  <div className={styles.subCardTop}>
                    <span className={styles.subCardLabel}>
                      <CalendarDays size={14} className="inline mr-1" aria-hidden="true" />
                      Cycle #{index + 1} · ID {cycle.id}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        className={styles.ghostBtn}
                        onClick={() => removeCycle(index)}
                        aria-label={`Remove cycle ${index + 1}`}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        Remove
                      </button>
                    )}
                  </div>

                  <div className={styles.fieldGridTwo}>
                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Cycle Label *</label>
                      <input
                        className={styles.input}
                        value={cycle.cycleLabel}
                        onChange={(e) => updateCycle(index, { cycleLabel: e.target.value })}
                        disabled={!canEdit}
                        placeholder="e.g., 2026 Summer Cohort"
                      />
                      {mergedErrors[`cycle_${index}_label`] && (
                        <p className={styles.fieldError}>{mergedErrors[`cycle_${index}_label`]}</p>
                      )}
                    </div>

                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Cycle Verification Status</label>
                      <select
                        className={styles.select}
                        value={cycle.verificationStatus}
                        onChange={(e) =>
                          updateCycle(index, {
                            verificationStatus: e.target.value as ProgramExamVerificationStatus,
                          })
                        }
                        disabled={!canEdit}
                      >
                        {Object.entries(PROGRAM_EXAM_VERIFICATION_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className={styles.fieldGridThree}>
                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Opening Date (YYYY-MM-DD) *</label>
                      <input
                        type="date"
                        className={styles.input}
                        value={cycle.openingDate}
                        onChange={(e) => updateCycle(index, { openingDate: e.target.value })}
                        disabled={!canEdit}
                      />
                      {mergedErrors[`cycle_${index}_openingDate`] && (
                        <p className={styles.fieldError}>
                          {mergedErrors[`cycle_${index}_openingDate`]}
                        </p>
                      )}
                    </div>

                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Deadline (YYYY-MM-DD) *</label>
                      <input
                        type="date"
                        className={styles.input}
                        value={cycle.deadline}
                        onChange={(e) => updateCycle(index, { deadline: e.target.value })}
                        disabled={!canEdit}
                      />
                      {mergedErrors[`cycle_${index}_deadline`] && (
                        <p className={styles.fieldError}>
                          {mergedErrors[`cycle_${index}_deadline`]}
                        </p>
                      )}
                    </div>

                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Assessment Date (Optional)</label>
                      <input
                        type="date"
                        className={styles.input}
                        value={cycle.assessmentDate || ''}
                        onChange={(e) => updateCycle(index, { assessmentDate: e.target.value })}
                        disabled={!canEdit}
                      />
                      {mergedErrors[`cycle_${index}_assessmentDate`] && (
                        <p className={styles.fieldError}>
                          {mergedErrors[`cycle_${index}_assessmentDate`]}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className={styles.fieldGridTwo}>
                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Official Application URL (HTTPS) *</label>
                      <input
                        type="url"
                        className={styles.input}
                        value={cycle.applicationUrl}
                        onChange={(e) => updateCycle(index, { applicationUrl: e.target.value })}
                        disabled={!canEdit}
                        placeholder="https://..."
                      />
                      {mergedErrors[`cycle_${index}_applicationUrl`] && (
                        <p className={styles.fieldError}>
                          {mergedErrors[`cycle_${index}_applicationUrl`]}
                        </p>
                      )}
                    </div>

                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>
                        Cycle Date Evidence (Required if Verified)
                      </label>
                      <input
                        className={styles.input}
                        value={cycle.evidenceNote}
                        onChange={(e) => updateCycle(index, { evidenceNote: e.target.value })}
                        disabled={!canEdit}
                        placeholder="Official timeline page URL or circular citation"
                      />
                      {mergedErrors[`cycle_${index}_evidenceNote`] && (
                        <p className={styles.fieldError}>
                          {mergedErrors[`cycle_${index}_evidenceNote`]}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Cycle Notes (Optional)</label>
                    <input
                      className={styles.input}
                      value={cycle.notes || ''}
                      onChange={(e) => updateCycle(index, { notes: e.target.value })}
                      disabled={!canEdit}
                      placeholder="Short factual guidance for this cycle"
                    />
                  </div>
                </div>
              ))
            )}
          </section>

          {/* Section 3: Preparation Guidance & Official Resources */}
          <section className={styles.panel} aria-labelledby="prog-prep-heading">
            <div className={styles.panelHeader}>
              <div>
                <h3 id="prog-prep-heading" className={styles.panelTitle}>
                  Preparation Guidance &amp; Official Resources
                </h3>
                <p className={styles.panelSub}>
                  Help students prepare responsibly between windows with structured milestones and
                  verified HTTPS portals.
                </p>
              </div>
              {canEdit && (
                <div className={styles.entityActions}>
                  <button type="button" className={styles.secondaryBtn} onClick={addStep}>
                    <Plus size={14} aria-hidden="true" />
                    Add Prep Step
                  </button>
                  <button type="button" className={styles.secondaryBtn} onClick={addResource}>
                    <Plus size={14} aria-hidden="true" />
                    Add Resource Link
                  </button>
                </div>
              )}
            </div>

            <div className={styles.fieldGroup}>
              <label htmlFor="prog-prep-bullets" className={styles.fieldLabel}>
                Summary Preparation Checklist (One step per line)
              </label>
              <textarea
                id="prog-prep-bullets"
                className={styles.textarea}
                value={preparationText}
                onChange={(e) => setPreparationText(e.target.value)}
                disabled={!canEdit}
                placeholder={'Study participating organizations\nSubmit genuine starter contributions\nDraft clear project proposal'}
              />
            </div>

            {stepDetails.map((step, idx) => (
              <div key={step._key} className={styles.subCard}>
                <div className={styles.subCardTop}>
                  <span className={styles.subCardLabel}>Preparation Milestone #{idx + 1}</span>
                  {canEdit && (
                    <button
                      type="button"
                      className={styles.ghostBtn}
                      onClick={() => removeStep(idx)}
                      aria-label={`Remove preparation milestone ${idx + 1}`}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className={styles.fieldGridTwo}>
                  <input
                    className={styles.input}
                    value={step.label}
                    onChange={(e) => updateStep(idx, { label: e.target.value })}
                    disabled={!canEdit}
                    aria-label={`Preparation milestone ${idx + 1} heading`}
                    placeholder="Step heading (e.g., Early contribution)"
                  />
                  <input
                    className={styles.input}
                    value={step.detail}
                    onChange={(e) => updateStep(idx, { detail: e.target.value })}
                    disabled={!canEdit}
                    aria-label={`Preparation milestone ${idx + 1} detail`}
                    placeholder="Concise actionable preparation detail"
                  />
                </div>
              </div>
            ))}

            {resources.map((res, idx) => (
              <div key={res._key} className={styles.subCard}>
                <div className={styles.subCardTop}>
                  <span className={styles.subCardLabel}>Official Resource #{idx + 1}</span>
                  {canEdit && (
                    <button
                      type="button"
                      className={styles.ghostBtn}
                      onClick={() => removeResource(idx)}
                      aria-label={`Remove official resource ${idx + 1}`}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className={styles.fieldGridThree}>
                  <input
                    className={styles.input}
                    value={res.label}
                    onChange={(e) => updateResource(idx, { label: e.target.value })}
                    disabled={!canEdit}
                    aria-label={`Official resource ${idx + 1} portal title`}
                    placeholder="Portal title"
                  />
                  <input
                    type="url"
                    className={styles.input}
                    value={res.url}
                    onChange={(e) => updateResource(idx, { url: e.target.value })}
                    disabled={!canEdit}
                    aria-label={`Official resource ${idx + 1} URL`}
                    placeholder="https://..."
                  />
                  <input
                    className={styles.input}
                    value={res.note}
                    onChange={(e) => updateResource(idx, { note: e.target.value })}
                    disabled={!canEdit}
                    aria-label={`Official resource ${idx + 1} description`}
                    placeholder="What students find here"
                  />
                </div>
                {(mergedErrors[`resource_${idx}_label`] || mergedErrors[`resource_${idx}_url`]) && (
                  <p className={styles.fieldError}>
                    {mergedErrors[`resource_${idx}_label`] || mergedErrors[`resource_${idx}_url`]}
                  </p>
                )}
              </div>
            ))}
          </section>
        </div>

        {/* Right Sidebar: Governance, Evidence & Revision History */}
        <aside className={styles.editorSidebar}>
          <section className={styles.panel}>
            <h3 className={styles.panelTitle}>Verification &amp; Lifecycle</h3>
            <p className={styles.panelSub}>
              Current state:{' '}
              <strong>
                {initialRecord
                  ? PROGRAM_EXAM_LIFECYCLE_LABELS[initialRecord.lifecycleStatus]
                  : 'New Draft'}
              </strong>
            </p>

            <div className={styles.fieldGroup}>
              <label htmlFor="prog-verif" className={styles.fieldLabel}>
                Verification Status *
              </label>
              <select
                id="prog-verif"
                className={styles.select}
                value={verificationStatus}
                onChange={(e) =>
                  setVerificationStatus(e.target.value as ProgramExamVerificationStatus)
                }
                disabled={!canEdit}
              >
                {Object.entries(PROGRAM_EXAM_VERIFICATION_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              {mergedErrors.verificationStatus && (
                <p className={styles.fieldError}>{mergedErrors.verificationStatus}</p>
              )}
            </div>

            <div className={styles.fieldGroup}>
              <label htmlFor="prog-evidence" className={styles.fieldLabel}>
                Supporting Evidence (Required to Publish)
              </label>
              <textarea
                id="prog-evidence"
                className={styles.textarea}
                value={supportingEvidence}
                onChange={(e) => setSupportingEvidence(e.target.value)}
                disabled={!canEdit}
                placeholder="Official portal URL, guidelines citation, or verified institutional reference"
              />
              {mergedErrors.supportingEvidence && (
                <p className={styles.fieldError}>{mergedErrors.supportingEvidence}</p>
              )}
            </div>

            <div className={styles.fieldGroup}>
              <label htmlFor="prog-change-reason" className={styles.fieldLabel}>
                Revision Summary Note
              </label>
              <input
                id="prog-change-reason"
                className={styles.input}
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
                disabled={!canEdit}
                placeholder="Summarize what changed for the audit log"
              />
            </div>

            {canEdit && (
              <div className="flex flex-col gap-2 pt-2">
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={isSaving}
                  onClick={() => handleSubmit('draft')}
                >
                  <Save size={15} aria-hidden="true" />
                  {isSaving ? 'Saving...' : 'Save as Draft'}
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={isSaving}
                  onClick={() => handleSubmit('pending_review')}
                >
                  <Send size={15} aria-hidden="true" />
                  Submit for Review
                </button>
                {canPublish && (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={isSaving}
                    onClick={() => handleSubmit('published')}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    Save &amp; Publish to Directory
                  </button>
                )}
                {initialRecord &&
                  canArchive &&
                  initialRecord.lifecycleStatus !== 'archived' &&
                  onTransitionLifecycle && (
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      disabled={isSaving}
                      onClick={() =>
                        onTransitionLifecycle(
                          initialRecord.id,
                          'archived',
                          changeReason.trim() || 'Archived from Program Management Studio'
                        )
                      }
                    >
                      Archive Program
                    </button>
                  )}
              </div>
            )}

            {initialRecord?.lifecycleStatus === 'published' && (
              <a
                href={`/programs/${initialRecord.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.ghostBtn}
              >
                Open live public program page
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
          </section>

          <section className={styles.panel}>
            <div className={styles.guardrailBar}>
              <ShieldAlert size={17} className={styles.guardrailIcon} aria-hidden="true" />
              <span>
                Public pages display only verified explicit cycles and never project upcoming dates
                from prior editions.
              </span>
            </div>
          </section>

          {initialRecord && (initialRecord.revisions || []).length > 0 && (
            <section className={styles.panel}>
              <h3 className={styles.panelTitle}>
                <History size={15} className="inline mr-1.5" aria-hidden="true" />
                Revision History ({initialRecord.revisionCount})
              </h3>
              <div className={styles.timelineList}>
                {initialRecord.revisions.slice(0, 6).map((rev) => (
                  <div key={`${rev.version}-${rev.timestamp}`} className={styles.timelineRow}>
                    <div className={styles.timelineTop}>
                      <span className={styles.timelineActor}>
                        v{rev.version} · {rev.actorEmail}
                      </span>
                      <span className={styles.timelineTime}>
                        {rev.timestamp.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <p className={styles.timelineSummary}>{rev.summary}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
