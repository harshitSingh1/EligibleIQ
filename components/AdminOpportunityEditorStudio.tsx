'use client';

import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  OPPORTUNITY_CATEGORIES,
  type AcademicStage,
  type DeadlineType,
  type OpportunityCategory,
  type OpportunityRecord,
  type SourceCategory,
  type WorkMode,
} from '@/lib/opportunities-data';
import {
  detectDuplicateOpportunities,
  hasAdminPermission,
  type AdminActorIdentity,
  type OpportunityCmsInput,
  type OpportunityLifecycleStatus,
} from '@/lib/admin/admin-engine';
import {
  ADMIN_STUDIO_STEPS,
  buildLiveStudentPreviewRecord,
  evaluatePublicationReadiness,
  getVerificationStatusLabel,
  parseCsvStrings,
  parseGraduationBatches,
  parseLineStrings,
  VERIFICATION_METHOD_OPTIONS,
  type AdminStudioStepId,
} from '@/lib/admin/opportunity-studio';
import {
  FormField,
  SelectInput,
  TextareaInput,
  TextInput,
} from '@/components/ui/design-system';
import { isSafePublicHttpUrl } from '@/lib/catalogue/records';
import { OpportunityCategoryArtwork } from './AdminD06Artwork';
import styles from './AdminD06OpportunityStudio.module.css';

const ACADEMIC_STAGES_LIST: AcademicStage[] = [
  'First Year',
  'Second Year',
  'Third Year',
  'Final Year',
  'Recent Graduate',
  'Early Career (0-3 Yrs)',
];

const WORK_MODE_OPTIONS: WorkMode[] = ['Remote', 'Hybrid', 'On-site'];

const COMPENSATION_TYPE_OPTIONS: OpportunityRecord['compensationType'][] = [
  'Stipend',
  'Salary',
  'Grant / Scholarship',
  'Prize Pool',
  'Unpaid / Academic',
];

const DEADLINE_TYPE_OPTIONS: DeadlineType[] = [
  'Officially announced',
  'Historically estimated',
  'Rolling applications',
  'Extended',
  'Closed',
];

const SOURCE_TYPE_OPTIONS: SourceCategory[] = [
  'Official source',
  'Authorized partner source',
  'Trusted third-party source',
  'Community submission',
];

export interface AdminOpportunityEditorStudioProps {
  actor: AdminActorIdentity;
  editingOpportunity: OpportunityRecord | null;
  existingCatalog: OpportunityRecord[];
  form: OpportunityCmsInput;
  onFormChange: React.Dispatch<React.SetStateAction<OpportunityCmsInput>>;
  skillsText: string;
  onSkillsTextChange: (value: string) => void;
  degreesText: string;
  onDegreesTextChange: (value: string) => void;
  branchesText: string;
  onBranchesTextChange: (value: string) => void;
  batchesText: string;
  onBatchesTextChange: (value: string) => void;
  maxExperienceText: string;
  onMaxExperienceTextChange: (value: string) => void;
  documentsText: string;
  onDocumentsTextChange: (value: string) => void;
  minCgpaText: string;
  onMinCgpaTextChange: (value: string) => void;
  minPercentageText: string;
  onMinPercentageTextChange: (value: string) => void;
  fieldErrors: Record<string, string>;
  preventSelfApproval: boolean;
  isSaving: boolean;
  onSave: (targetStatus: OpportunityLifecycleStatus) => Promise<void> | void;
  onBackToCatalogue: () => void;
  onResetForm: () => void;
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function AdminOpportunityEditorStudio({
  actor,
  editingOpportunity,
  existingCatalog,
  form,
  onFormChange,
  skillsText,
  onSkillsTextChange,
  degreesText,
  onDegreesTextChange,
  branchesText,
  onBranchesTextChange,
  batchesText,
  onBatchesTextChange,
  maxExperienceText,
  onMaxExperienceTextChange,
  documentsText,
  onDocumentsTextChange,
  minCgpaText,
  onMinCgpaTextChange,
  minPercentageText,
  onMinPercentageTextChange,
  fieldErrors,
  preventSelfApproval,
  isSaving,
  onSave,
  onBackToCatalogue,
  onResetForm,
}: AdminOpportunityEditorStudioProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeStepId, setActiveStepId] = useState<AdminStudioStepId>('basics');

  const activeStepIndex = useMemo(
    () => ADMIN_STUDIO_STEPS.findIndex((step) => step.id === activeStepId),
    [activeStepId]
  );
  const activeStep = ADMIN_STUDIO_STEPS[Math.max(0, activeStepIndex)];

  const batchParseResult = useMemo(
    () => parseGraduationBatches(batchesText),
    [batchesText]
  );

  const maxExperienceTrimmed = maxExperienceText.trim();
  const maxExperienceBlank = maxExperienceTrimmed.length === 0;
  const parsedMaxExperience = useMemo(() => {
    if (maxExperienceBlank) return 0;
    const num = Number(maxExperienceTrimmed);
    return Number.isFinite(num) ? Math.floor(num) : -1;
  }, [maxExperienceBlank, maxExperienceTrimmed]);

  const liveInput: OpportunityCmsInput = useMemo(
    () => ({
      ...form,
      eligibleDegrees: parseCsvStrings(degreesText),
      eligibleBranches: parseCsvStrings(branchesText),
      eligibleBatches: batchParseResult.batches,
      requiredSkills: parseCsvStrings(skillsText),
      requiredDocuments: parseLineStrings(documentsText),
      maxExperienceMonths: parsedMaxExperience,
      minCgpa: parseOptionalNumber(minCgpaText),
      minPercentage: parseOptionalNumber(minPercentageText),
    }),
    [
      form,
      degreesText,
      branchesText,
      batchParseResult.batches,
      skillsText,
      documentsText,
      parsedMaxExperience,
      minCgpaText,
      minPercentageText,
    ]
  );

  const previewRecord = useMemo(
    () =>
      buildLiveStudentPreviewRecord({
        input: liveInput,
        existingOpportunity: editingOpportunity,
      }),
    [liveInput, editingOpportunity]
  );

  const readiness = useMemo(
    () =>
      evaluatePublicationReadiness({
        input: liveInput,
        actor,
        existingOpportunity: editingOpportunity,
        existingCatalog,
        preventSelfApproval,
        maxExperienceBlank,
      }),
    [
      liveInput,
      actor,
      editingOpportunity,
      existingCatalog,
      preventSelfApproval,
      maxExperienceBlank,
    ]
  );

  const duplicateWarnings = useMemo(
    () => detectDuplicateOpportunities(liveInput, existingCatalog),
    [liveInput, existingCatalog]
  );

  const canPublish = hasAdminPermission(actor.role, 'publish_opportunity');

  const stepHasErrors = (stepFieldKeys: string[]) =>
    stepFieldKeys.some((key) => Boolean(fieldErrors[key]));

  const goPreviousStep = () => {
    if (activeStepIndex > 0) {
      setActiveStepId(ADMIN_STUDIO_STEPS[activeStepIndex - 1].id);
    }
  };

  const goNextStep = () => {
    if (activeStepIndex < ADMIN_STUDIO_STEPS.length - 1) {
      setActiveStepId(ADMIN_STUDIO_STEPS[activeStepIndex + 1].id);
    }
  };

  const hasPreviewVerifiedBadge =
    previewRecord.verificationStatus === 'officially_verified' ||
    previewRecord.verificationStatus === 'verified_third_party';

  return (
    <div className={styles.studioRoot} data-testid="admin-opportunity-editor-studio">
      {/* Studio Header */}
      <section className={styles.headerBand}>
        <div className={styles.headerCopy}>
          <span className={styles.eyebrow}>
            {editingOpportunity ? 'Edit Authoritative Record' : 'Guided Editorial Creation'}
          </span>
          <h1 className={styles.pageTitle}>
            {editingOpportunity ? 'Update opportunity record' : 'Create verified opportunity'}
          </h1>
          <p className={styles.pageSubtitle}>
            {editingOpportunity
              ? `Preserving stable ID #${editingOpportunity.id} so existing student bookmarks and applications stay linked.`
              : 'Record only verified facts from official organizer notices. Leave unannounced optional fields blank rather than estimating.'}
          </p>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={onBackToCatalogue}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back to catalogue</span>
            </button>
            {!editingOpportunity && (
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={onResetForm}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Reset blank form</span>
              </button>
            )}
          </div>
        </div>
        <div className={styles.headerVisual}>
          <OpportunityCategoryArtwork
            category={form.category}
            className={styles.categoryArtwork}
          />
        </div>
      </section>

      {/* Split Workspace: 5-Step Guided Studio + Sticky Live Student Preview */}
      <div className={styles.editorSplit}>
        <div className={styles.editorCanvas}>
          {/* 5-Step Progress Rail */}
          <nav className={styles.stepRail} aria-label="Opportunity creation steps">
            {ADMIN_STUDIO_STEPS.map((step) => {
              const isActive = step.id === activeStepId;
              const hasErr = stepHasErrors(step.fieldKeys);
              return (
                <button
                  key={step.id}
                  type="button"
                  aria-current={isActive ? 'step' : undefined}
                  onClick={() => setActiveStepId(step.id)}
                  className={`${styles.stepButton} ${
                    isActive ? styles.stepButtonActive : ''
                  } ${hasErr ? styles.stepButtonError : ''}`}
                >
                  <span className={styles.stepIndex}>
                    0{step.index}
                    {hasErr ? ' · Check' : ''}
                  </span>
                  <span className={styles.stepLabel}>{step.shortTitle}</span>
                </button>
              );
            })}
          </nav>

          {/* Duplicate Warning Banner */}
          {duplicateWarnings.length > 0 && (
            <div className={styles.duplicateAlert} role="alert">
              <div className={styles.metaLine}>
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <strong className={styles.metaStrong}>
                  Possible duplicate detected in existing catalogue
                </strong>
              </div>
              {duplicateWarnings.map((dup) => (
                <div key={dup.existingId}>
                  Matches #{dup.existingId}: {dup.existingTitle} ({dup.existingOrganization}) via{' '}
                  {dup.matchReason === 'exact_title_and_org'
                    ? 'identical title and organization'
                    : 'same official URL'}
                  .
                </div>
              ))}
            </div>
          )}

          {/* Active Step Header */}
          <div className={styles.stepBodyHeader}>
            <h2 className={styles.stepHeading}>
              Step {activeStep.index}: {activeStep.title}
            </h2>
            <p className={styles.stepSubheading}>{activeStep.subtitle}</p>
          </div>

          {/* Step Content */}
          <motion.div
            key={activeStepId}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className={styles.fieldGrid}
          >
            {/* STEP 1: BASICS */}
            {activeStepId === 'basics' && (
              <>
                <div className={styles.fullSpan}>
                  <FormField
                    label="Opportunity title"
                    required
                    error={fieldErrors.title}
                  >
                    {(fieldProps) => (
                      <TextInput
                        {...fieldProps}
                        value={form.title}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, title: e.target.value }))
                        }
                        placeholder="Official program, fellowship, scholarship, or role title"
                      />
                    )}
                  </FormField>
                </div>

                <FormField
                  label="Organizer / institution"
                  required
                  error={fieldErrors.organization}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={form.organization}
                      onChange={(e) =>
                        onFormChange((prev) => ({ ...prev, organization: e.target.value }))
                      }
                      placeholder="Issuing company, university, ministry, or foundation"
                    />
                  )}
                </FormField>

                <FormField label="Canonical category" required error={fieldErrors.category}>
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={form.category}
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          category: e.target.value as OpportunityCategory,
                        }))
                      }
                    >
                      {OPPORTUNITY_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {category}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                </FormField>

                <FormField
                  label="Program type / classification"
                  required
                  error={fieldErrors.classification}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={form.classification}
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          classification: e.target.value,
                        }))
                      }
                      placeholder="e.g. Summer Internship, National Scholarship, PSU Exam"
                    />
                  )}
                </FormField>

                <FormField label="Work / attendance mode" required error={fieldErrors.workMode}>
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={form.workMode}
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          workMode: e.target.value as WorkMode,
                        }))
                      }
                    >
                      {WORK_MODE_OPTIONS.map((mode) => (
                        <option key={mode} value={mode}>
                          {mode}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                </FormField>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Location or geographic scope"
                    required
                    error={fieldErrors.location}
                  >
                    {(fieldProps) => (
                      <TextInput
                        {...fieldProps}
                        value={form.location}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, location: e.target.value }))
                        }
                        placeholder="e.g. Bengaluru, Pan-India, Online (Global)"
                      />
                    )}
                  </FormField>
                </div>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Student-facing summary"
                    required
                    error={fieldErrors.summary}
                    hint={`${form.summary.trim().length} / 600 characters. State scope and key benefits factually.`}
                  >
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={4}
                        value={form.summary}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, summary: e.target.value }))
                        }
                        placeholder="Concise overview of what the opportunity covers and who should apply."
                      />
                    )}
                  </FormField>
                </div>
              </>
            )}

            {/* STEP 2: ELIGIBILITY & QUALIFICATIONS */}
            {activeStepId === 'eligibility' && (
              <>
                <div className={styles.fullSpan}>
                  <FormField
                    label="Eligible academic stages"
                    required
                    error={fieldErrors.eligibleStages}
                    hint="Select only the stages explicitly listed in the organizer notice."
                  >
                    {({ id }) => (
                      <div id={id} className={styles.stageButtonGroup}>
                        {ACADEMIC_STAGES_LIST.map((stage) => {
                          const active = form.eligibleStages.includes(stage);
                          return (
                            <button
                              key={stage}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onFormChange((prev) => ({
                                  ...prev,
                                  eligibleStages: active
                                    ? prev.eligibleStages.filter((s) => s !== stage)
                                    : [...prev.eligibleStages, stage],
                                }))
                              }
                              className={`${styles.stageToggleBtn} ${
                                active ? styles.stageToggleBtnActive : ''
                              }`}
                            >
                              {stage}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </FormField>
                </div>

                <FormField
                  label="Eligible degrees / qualifications (comma separated)"
                  required
                  error={fieldErrors.eligibleDegrees}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={degreesText}
                      onChange={(e) => onDegreesTextChange(e.target.value)}
                      placeholder="e.g. B.Tech, B.E., M.Sc, Any Undergraduate"
                    />
                  )}
                </FormField>

                <FormField
                  label="Eligible branches / disciplines (comma separated)"
                  optionalLabel
                  hint="Leave blank if open to all branches or unspecified."
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={branchesText}
                      onChange={(e) => onBranchesTextChange(e.target.value)}
                      placeholder="e.g. CSE, ECE, Electrical, Economics"
                    />
                  )}
                </FormField>

                <FormField
                  label="Graduation batches (4-digit years, comma separated)"
                  required
                  error={
                    fieldErrors.eligibleBatches ||
                    (batchParseResult.invalidTokens.length > 0
                      ? `Invalid graduation year token(s): ${batchParseResult.invalidTokens.join(', ')}`
                      : undefined)
                  }
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={batchesText}
                      onChange={(e) => onBatchesTextChange(e.target.value)}
                      placeholder="e.g. 2026, 2027"
                    />
                  )}
                </FormField>

                <FormField
                  label="Maximum experience in months"
                  required
                  error={fieldErrors.maxExperienceMonths}
                  hint="Enter 0 for freshers or students only. Never left guessed."
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      type="number"
                      min={0}
                      max={120}
                      value={maxExperienceText}
                      onChange={(e) => onMaxExperienceTextChange(e.target.value)}
                      placeholder="e.g. 0 or 12"
                    />
                  )}
                </FormField>

                <FormField
                  label="Required qualifying exam"
                  optionalLabel
                  hint='Leave blank or enter "None" if no entrance exam is required.'
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={form.requiredExam}
                      onChange={(e) =>
                        onFormChange((prev) => ({ ...prev, requiredExam: e.target.value }))
                      }
                      placeholder="e.g. GATE, UGC NET, None"
                    />
                  )}
                </FormField>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Required skills / domains (comma separated)"
                    optionalLabel
                  >
                    {(fieldProps) => (
                      <TextInput
                        {...fieldProps}
                        value={skillsText}
                        onChange={(e) => onSkillsTextChange(e.target.value)}
                        placeholder="e.g. Python, Embedded Systems, Research Writing"
                      />
                    )}
                  </FormField>
                </div>

                <FormField
                  label="Minimum CGPA (out of 10)"
                  optionalLabel
                  error={fieldErrors.minCgpa}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      type="number"
                      step="0.1"
                      min={0}
                      max={10}
                      value={minCgpaText}
                      onChange={(e) => onMinCgpaTextChange(e.target.value)}
                      placeholder="Leave blank if not specified"
                    />
                  )}
                </FormField>

                <FormField
                  label="Minimum percentage (0 to 100)"
                  optionalLabel
                  error={fieldErrors.minPercentage}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      type="number"
                      step="0.5"
                      min={0}
                      max={100}
                      value={minPercentageText}
                      onChange={(e) => onMinPercentageTextChange(e.target.value)}
                      placeholder="Leave blank if not specified"
                    />
                  )}
                </FormField>

                <div className={styles.fullSpan}>
                  <label className={styles.checkboxRow}>
                    <input
                      type="checkbox"
                      checked={Boolean(form.noActiveBacklogsRequired)}
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          noActiveBacklogsRequired: e.target.checked,
                        }))
                      }
                      className={styles.checkboxControl}
                    />
                    <span>No active academic backlogs required by organizer</span>
                  </label>
                </div>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Eligibility clarifications or edge-case notes"
                    optionalLabel
                  >
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={2}
                        value={form.ambiguousEligibilityNote || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({
                            ...prev,
                            ambiguousEligibilityNote: e.target.value,
                          }))
                        }
                        placeholder="Record exact age limits, category relaxations, or residency conditions if announced."
                      />
                    )}
                  </FormField>
                </div>
              </>
            )}

            {/* STEP 3: COMPENSATION, FEES & DATES */}
            {activeStepId === 'schedule' && (
              <>
                <FormField
                  label="Compensation, stipend, or grant"
                  required
                  error={fieldErrors.compensation}
                  hint='Enter exact announced figures or "Not disclosed by organizer".'
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={form.compensation}
                      onChange={(e) =>
                        onFormChange((prev) => ({ ...prev, compensation: e.target.value }))
                      }
                      placeholder="e.g. INR 25,000 / month or Not disclosed by organizer"
                    />
                  )}
                </FormField>

                <FormField label="Compensation type" required>
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={form.compensationType}
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          compensationType: e.target.value as OpportunityRecord['compensationType'],
                        }))
                      }
                    >
                      {COMPENSATION_TYPE_OPTIONS.map((compType) => (
                        <option key={compType} value={compType}>
                          {compType}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                </FormField>

                <FormField
                  label="Application fee"
                  optionalLabel
                  hint="Leave blank unless an application or examination fee is explicitly announced."
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={form.applicationFee || ''}
                      onChange={(e) =>
                        onFormChange((prev) => ({ ...prev, applicationFee: e.target.value }))
                      }
                      placeholder="e.g. No fee, or INR 500 (exempt for SC/ST/PwD)"
                    />
                  )}
                </FormField>

                <FormField
                  label="Application opening date"
                  optionalLabel
                  error={fieldErrors.openingDate}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      type="date"
                      value={form.openingDate || ''}
                      onChange={(e) =>
                        onFormChange((prev) => ({ ...prev, openingDate: e.target.value }))
                      }
                    />
                  )}
                </FormField>

                <FormField
                  label="Assessment or exam date"
                  optionalLabel
                  error={fieldErrors.assessmentDate}
                  hint="Record only if explicitly published by the organizer."
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      type="date"
                      value={form.assessmentDate || ''}
                      onChange={(e) =>
                        onFormChange((prev) => ({ ...prev, assessmentDate: e.target.value }))
                      }
                    />
                  )}
                </FormField>

                <FormField label="Deadline type" required>
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={form.deadlineType}
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          deadlineType: e.target.value as DeadlineType,
                        }))
                      }
                    >
                      {DEADLINE_TYPE_OPTIONS.map((dlType) => (
                        <option key={dlType} value={dlType}>
                          {dlType}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                </FormField>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Application deadline"
                    required
                    error={fieldErrors.deadline}
                    hint={
                      form.deadlineType === 'Officially announced' ||
                      form.deadlineType === 'Extended'
                        ? 'Use exact YYYY-MM-DD date from the official notification.'
                        : 'Enter Rolling or the organizer stated window truthfully without guessing exact dates.'
                    }
                  >
                    {(fieldProps) => (
                      <TextInput
                        {...fieldProps}
                        type={
                          form.deadlineType === 'Officially announced' ||
                          form.deadlineType === 'Extended'
                            ? 'date'
                            : 'text'
                        }
                        value={form.deadline}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, deadline: e.target.value }))
                        }
                        placeholder={
                          form.deadlineType === 'Officially announced' ||
                          form.deadlineType === 'Extended'
                            ? 'YYYY-MM-DD'
                            : 'e.g. Rolling or Expected Nov 2026'
                        }
                      />
                    )}
                  </FormField>
                </div>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Important dates & schedule milestones"
                    optionalLabel
                  >
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={3}
                        value={form.importantDates || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, importantDates: e.target.value }))
                        }
                        placeholder="Record announced admit card, shortlist, interview, or result dates without inventing unannounced dates."
                      />
                    )}
                  </FormField>
                </div>
              </>
            )}

            {/* STEP 4: SELECTION & APPLICATION */}
            {activeStepId === 'application' && (
              <>
                <div className={styles.fullSpan}>
                  <FormField
                    label="Official opportunity URL"
                    required
                    error={fieldErrors.officialUrl}
                    hint="Must be a public http(s) URL owned by the organizer or authorized portal."
                  >
                    {(fieldProps) => (
                      <TextInput
                        {...fieldProps}
                        type="url"
                        value={form.officialUrl}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, officialUrl: e.target.value }))
                        }
                        placeholder="https://..."
                      />
                    )}
                  </FormField>
                </div>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Direct application portal URL"
                    optionalLabel
                    error={fieldErrors.applicationUrl}
                    hint="Fill only if applications are submitted on a separate official form URL."
                  >
                    {(fieldProps) => (
                      <TextInput
                        {...fieldProps}
                        type="url"
                        value={form.applicationUrl || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, applicationUrl: e.target.value }))
                        }
                        placeholder="https://..."
                      />
                    )}
                  </FormField>
                </div>

                <div className={styles.fullSpan}>
                  <FormField label="Selection process & stages" optionalLabel>
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={3}
                        value={form.selectionProcess || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, selectionProcess: e.target.value }))
                        }
                        placeholder="e.g. Stage 1: Online coding test, Stage 2: Technical panel interview"
                      />
                    )}
                  </FormField>
                </div>

                <div className={styles.fullSpan}>
                  <FormField label="Application instructions" optionalLabel>
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={3}
                        value={form.applicationInstructions || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({
                            ...prev,
                            applicationInstructions: e.target.value,
                          }))
                        }
                        placeholder="Step-by-step submission instructions directly from the organizer circular."
                      />
                    )}
                  </FormField>
                </div>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Required documents (one per line or comma separated)"
                    optionalLabel
                  >
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={3}
                        value={documentsText}
                        onChange={(e) => onDocumentsTextChange(e.target.value)}
                        placeholder="Resume, Bonafide certificate, Academic transcripts"
                      />
                    )}
                  </FormField>
                </div>
              </>
            )}

            {/* STEP 5: SOURCE & VERIFICATION EVIDENCE */}
            {activeStepId === 'evidence' && (
              <>
                <FormField
                  label="Authoritative source name"
                  required
                  error={fieldErrors.sourceName}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={form.sourceName}
                      onChange={(e) =>
                        onFormChange((prev) => ({ ...prev, sourceName: e.target.value }))
                      }
                      placeholder="e.g. ISRO Careers Portal, National Scholarship Portal"
                    />
                  )}
                </FormField>

                <FormField label="Source tier" required>
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={form.sourceType}
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          sourceType: e.target.value as SourceCategory,
                        }))
                      }
                    >
                      {SOURCE_TYPE_OPTIONS.map((sourceType) => (
                        <option key={sourceType} value={sourceType}>
                          {sourceType}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                </FormField>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Canonical URL"
                    optionalLabel
                    error={fieldErrors.canonicalUrl}
                    hint="Optional deduplication permalink if different from the primary official URL."
                  >
                    {(fieldProps) => (
                      <TextInput
                        {...fieldProps}
                        type="url"
                        value={form.canonicalUrl || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({ ...prev, canonicalUrl: e.target.value }))
                        }
                        placeholder="https://..."
                      />
                    )}
                  </FormField>
                </div>

                <FormField
                  label="Verification status"
                  required
                  hint="Select Officially verified or Verified third-party only after confirming source evidence."
                >
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={form.verificationStatus || 'needs_review'}
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          verificationStatus: e.target
                            .value as OpportunityRecord['verificationStatus'],
                        }))
                      }
                    >
                      <option value="needs_review">Needs verification (not live)</option>
                      <option value="officially_verified">Officially verified</option>
                      <option value="verified_third_party">Verified third-party</option>
                    </SelectInput>
                  )}
                </FormField>

                <FormField
                  label="Verification method preset"
                  optionalLabel
                  hint="How this listing was verified against the official organizer."
                >
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={
                        VERIFICATION_METHOD_OPTIONS.includes(
                          (form.verificationMethod || '') as (typeof VERIFICATION_METHOD_OPTIONS)[number]
                        )
                          ? form.verificationMethod || ''
                          : ''
                      }
                      onChange={(e) =>
                        onFormChange((prev) => ({
                          ...prev,
                          verificationMethod: e.target.value,
                        }))
                      }
                    >
                      <option value="">Select preset verification method</option>
                      {VERIFICATION_METHOD_OPTIONS.map((method) => (
                        <option key={method} value={method}>
                          {method}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                </FormField>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Custom verification method or circular ID"
                    optionalLabel
                  >
                    {(fieldProps) => (
                      <TextInput
                        {...fieldProps}
                        value={form.verificationMethod || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({
                            ...prev,
                            verificationMethod: e.target.value,
                          }))
                        }
                        placeholder="e.g. Verified PDF notification Advt. No. 04/2026 on official domain"
                      />
                    )}
                  </FormField>
                </div>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Supporting evidence (private admin-only)"
                    optionalLabel
                    hint="Record PDF circular URL, archive link, or verification proof. Hidden from students."
                  >
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={2}
                        value={form.supportingEvidence || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({
                            ...prev,
                            supportingEvidence: e.target.value,
                          }))
                        }
                        placeholder="Reference link or summary of the official circular checked during verification."
                      />
                    )}
                  </FormField>
                </div>

                <div className={styles.fullSpan}>
                  <FormField
                    label="Internal reviewer notes (private admin-only)"
                    optionalLabel
                  >
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={2}
                        value={form.verificationNotes || ''}
                        onChange={(e) =>
                          onFormChange((prev) => ({
                            ...prev,
                            verificationNotes: e.target.value,
                          }))
                        }
                        placeholder="Internal editorial context or follow-up check dates. Never displayed to students."
                      />
                    )}
                  </FormField>
                </div>

                {/* Explicit Publication Readiness Gate */}
                <div className={`${styles.readinessBox} ${styles.fullSpan}`}>
                  <h3 className={styles.inspectorBlockTitle}>
                    Publication readiness &amp; evidence gate
                  </h3>
                  {readiness.checks.map((check) => (
                    <div key={check.id} className={styles.readinessRow}>
                      {check.passed ? (
                        <CheckCircle2
                          className={`w-4 h-4 ${styles.readinessOk}`}
                          aria-hidden="true"
                        />
                      ) : (
                        <AlertTriangle
                          className={`w-4 h-4 ${styles.readinessBlocked}`}
                          aria-hidden="true"
                        />
                      )}
                      <div>
                        <strong className={styles.metaStrong}>{check.label}</strong>
                        <div className={styles.metaLine}>{check.hint}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </motion.div>

          {/* Footer Navigation & Controlled Publication Actions */}
          <div className={styles.editorFooter}>
            <div className={styles.footerGroup}>
              <button
                type="button"
                disabled={activeStepIndex <= 0}
                onClick={goPreviousStep}
                className={styles.secondaryBtn}
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                <span>Previous</span>
              </button>
              {activeStepIndex < ADMIN_STUDIO_STEPS.length - 1 && (
                <button
                  type="button"
                  onClick={goNextStep}
                  className={styles.secondaryBtn}
                >
                  <span>Next step</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className={styles.footerGroup}>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => onSave('draft')}
                className={styles.secondaryBtn}
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>Save draft</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => onSave('pending_review')}
                className={styles.secondaryBtn}
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Submit for review</span>
              </button>

              {canPublish && (
                <button
                  type="button"
                  disabled={isSaving || !readiness.canPublish}
                  onClick={() => onSave('published')}
                  className={styles.primaryBtn}
                  title={
                    readiness.canPublish
                      ? 'Publish verified opportunity live'
                      : readiness.blockingReasons[0]
                  }
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Verify &amp; publish live</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Sticky Live Student-Facing Preview */}
        <aside className={styles.previewColumn} aria-label="Live student-facing preview">
          <div className={styles.previewCard} data-testid="live-student-preview-card">
            <div className={styles.previewBanner}>
              <span className={styles.previewPrivacyTag}>Live Student Preview</span>
              <span>
                {hasPreviewVerifiedBadge
                  ? getVerificationStatusLabel(previewRecord.verificationStatus)
                  : 'Unpublished preview'}
              </span>
            </div>

            <div className={styles.previewHero}>
              <OpportunityCategoryArtwork
                category={previewRecord.category}
                className={styles.categoryArtwork}
              />
              <div className={styles.listingMain}>
                <div className={styles.metaLine}>
                  <span>{previewRecord.category}</span>
                  {previewRecord.classification && (
                    <>
                      <span>·</span>
                      <span>{previewRecord.classification}</span>
                    </>
                  )}
                </div>
                <h2 className={styles.previewTitle}>
                  {previewRecord.title || 'Untitled opportunity'}
                </h2>
                <div className={styles.metaLine}>
                  <span className={styles.metaStrong}>
                    {previewRecord.organization || 'Organizer not entered'}
                  </span>
                  <span>·</span>
                  <span>
                    {previewRecord.workMode}
                    {previewRecord.location ? ` · ${previewRecord.location}` : ''}
                  </span>
                </div>
              </div>
            </div>

            <p className={styles.previewSummary}>
              {previewRecord.summary ||
                'Add a concise factual overview to preview how students read this listing.'}
            </p>

            <div className={styles.previewFacts}>
              <div className={styles.previewFact}>
                <div className={styles.previewFactLabel}>Deadline</div>
                <div className={styles.previewFactValue}>
                  {previewRecord.deadline || 'Not entered'}
                </div>
                <div className={styles.previewFactLabel}>{previewRecord.deadlineType}</div>
              </div>

              <div className={styles.previewFact}>
                <div className={styles.previewFactLabel}>{previewRecord.compensationType}</div>
                <div className={styles.previewFactValue}>
                  {previewRecord.compensation || 'Not entered'}
                </div>
              </div>

              {previewRecord.applicationFee && (
                <div className={styles.previewFact}>
                  <div className={styles.previewFactLabel}>Application fee</div>
                  <div className={styles.previewFactValue}>{previewRecord.applicationFee}</div>
                </div>
              )}

              {previewRecord.openingDate && (
                <div className={styles.previewFact}>
                  <div className={styles.previewFactLabel}>Opens on</div>
                  <div className={styles.previewFactValue}>{previewRecord.openingDate}</div>
                </div>
              )}

              {previewRecord.assessmentDate && (
                <div className={styles.previewFact}>
                  <div className={styles.previewFactLabel}>Assessment date</div>
                  <div className={styles.previewFactValue}>{previewRecord.assessmentDate}</div>
                </div>
              )}
            </div>

            {/* Eligibility & Qualifications Preview */}
            <div className={styles.previewSection}>
              <span className={styles.previewSectionTitle}>Eligibility &amp; qualifications</span>
              <div>
                <strong>Stages:</strong>{' '}
                {previewRecord.eligibleStages.length > 0
                  ? previewRecord.eligibleStages.join(', ')
                  : 'Not selected yet'}
              </div>
              <div>
                <strong>Degrees:</strong>{' '}
                {previewRecord.eligibleDegrees.length > 0
                  ? previewRecord.eligibleDegrees.join(', ')
                  : 'Not entered yet'}
              </div>
              {previewRecord.eligibleBranches && previewRecord.eligibleBranches.length > 0 && (
                <div>
                  <strong>Branches:</strong> {previewRecord.eligibleBranches.join(', ')}
                </div>
              )}
              <div>
                <strong>Graduation batches:</strong>{' '}
                {previewRecord.eligibleBatches.length > 0
                  ? previewRecord.eligibleBatches.join(', ')
                  : 'Not entered yet'}
              </div>
              <div>
                <strong>Max experience:</strong>{' '}
                {maxExperienceBlank
                  ? 'Not entered yet'
                  : previewRecord.maxExperienceMonths === 0
                    ? '0 months (Freshers eligible)'
                    : `${previewRecord.maxExperienceMonths} months`}
              </div>
              {previewRecord.requiredExam && (
                <div>
                  <strong>Qualifying exam:</strong> {previewRecord.requiredExam}
                </div>
              )}
              {typeof previewRecord.minCgpa === 'number' && (
                <div>
                  <strong>Minimum CGPA:</strong> {previewRecord.minCgpa} / 10
                </div>
              )}
              {typeof previewRecord.minPercentage === 'number' && (
                <div>
                  <strong>Minimum percentage:</strong> {previewRecord.minPercentage}%
                </div>
              )}
              {previewRecord.noActiveBacklogsRequired && (
                <div>
                  <strong>Backlogs:</strong> No active backlogs required
                </div>
              )}
              {previewRecord.ambiguousEligibilityNote && (
                <div>
                  <strong>Notes:</strong> {previewRecord.ambiguousEligibilityNote}
                </div>
              )}
            </div>

            {previewRecord.selectionProcess && (
              <div className={styles.previewSection}>
                <span className={styles.previewSectionTitle}>Selection process</span>
                <div>{previewRecord.selectionProcess}</div>
              </div>
            )}

            {previewRecord.applicationInstructions && (
              <div className={styles.previewSection}>
                <span className={styles.previewSectionTitle}>Application instructions</span>
                <div>{previewRecord.applicationInstructions}</div>
              </div>
            )}

            {previewRecord.importantDates && (
              <div className={styles.previewSection}>
                <span className={styles.previewSectionTitle}>Important dates</span>
                <div>{previewRecord.importantDates}</div>
              </div>
            )}

            {previewRecord.requiredDocuments && previewRecord.requiredDocuments.length > 0 && (
              <div className={styles.previewSection}>
                <span className={styles.previewSectionTitle}>Required documents</span>
                <div>{previewRecord.requiredDocuments.join(' · ')}</div>
              </div>
            )}

            <div className={styles.previewSection}>
              <span className={styles.previewSectionTitle}>Official source</span>
              <div className={styles.metaLine}>
                <span>{previewRecord.sourceName || 'Source name not entered'}</span>
                <span>·</span>
                <span>{previewRecord.sourceType}</span>
              </div>
              {previewRecord.officialUrl && isSafePublicHttpUrl(previewRecord.officialUrl) && (
                <a
                  href={previewRecord.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.iconActionBtn}
                >
                  <span>Verify official link</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}
            </div>

            <div className={styles.previewSection}>
              <span>
                Private verification evidence and internal reviewer notes stay hidden from students.
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
