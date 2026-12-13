'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  History,
  Link2,
  Plus,
  Save,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { CAREER_HUBS, type CareerHubId } from '@/lib/discovery/career-hubs';
import {
  EXAM_CATEGORY_LABELS,
  PROGRAM_EXAM_LIFECYCLE_LABELS,
  PROGRAM_EXAM_VERIFICATION_LABELS,
  normalizeSlug,
  validateExamDefinitionInput,
  type AuthoritativeExamDefinition,
  type ExamDefinitionAccent,
  type ExamDefinitionCategory,
  type ExamDefinitionUpsertInput,
  type ExamOpportunityMapping,
  type ProgramExamLifecycleStatus,
  type ProgramExamVerificationStatus,
} from '@/lib/programs-exams/types';
import styles from './AdminD06ProgramExamStudio.module.css';

export interface PublishedOpportunityOption {
  id: string;
  slug: string;
  title: string;
  organization: string;
  category: string;
  deadline: string;
  requiredExam?: string;
}

interface AdminExamEditorPanelProps {
  initialRecord: AuthoritativeExamDefinition | null;
  publishedOpportunities: PublishedOpportunityOption[];
  canEdit: boolean;
  canPublish: boolean;
  canArchive: boolean;
  isSaving: boolean;
  serverError: string | null;
  serverFieldErrors?: Record<string, string>;
  onCancel: () => void;
  onSave: (input: ExamDefinitionUpsertInput) => Promise<void>;
  onTransitionLifecycle?: (
    examId: string,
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

export default function AdminExamEditorPanel({
  initialRecord,
  publishedOpportunities,
  canEdit,
  canPublish,
  canArchive,
  isSaving,
  serverError,
  serverFieldErrors = {},
  onCancel,
  onSave,
  onTransitionLifecycle,
}: AdminExamEditorPanelProps) {
  const [officialName, setOfficialName] = useState(initialRecord?.officialName || '');
  const [shortTitle, setShortTitle] = useState(initialRecord?.shortTitle || '');
  const [slug, setSlug] = useState(initialRecord?.slug || '');
  const [aliasesText, setAliasesText] = useState((initialRecord?.aliases || []).join(', '));
  const [conductingBody, setConductingBody] = useState(initialRecord?.conductingBody || '');
  const [officialWebsiteUrl, setOfficialWebsiteUrl] = useState(
    initialRecord?.officialWebsiteUrl || ''
  );
  const [category, setCategory] = useState<ExamDefinitionCategory>(
    initialRecord?.category || 'gate'
  );
  const [accent, setAccent] = useState<ExamDefinitionAccent>(initialRecord?.accent || 'indigo');
  const [badge, setBadge] = useState(initialRecord?.badge || '');
  const [subtitle, setSubtitle] = useState(initialRecord?.subtitle || '');
  const [papersText, setPapersText] = useState((initialRecord?.papers || []).join(', '));
  const [paperPlaceholder, setPaperPlaceholder] = useState(
    initialRecord?.paperPlaceholder || ''
  );
  const [acceptedScores, setAcceptedScores] = useState(initialRecord?.acceptedScores || '');
  const [scorePlaceholder, setScorePlaceholder] = useState(initialRecord?.scorePlaceholder || '');
  const [yearsText, setYearsText] = useState((initialRecord?.qualificationYears || []).join(', '));
  const [validityPeriod, setValidityPeriod] = useState(initialRecord?.validityPeriod || '');
  const [validityPlaceholder, setValidityPlaceholder] = useState(
    initialRecord?.validityPlaceholder || ''
  );
  const [disclaimer, setDisclaimer] = useState(
    initialRecord?.disclaimer ||
      'Self-reported examination record. Qualifying in this exam does not guarantee shortlisting or selection; verify official notices.'
  );
  const [explicitMappings, setExplicitMappings] = useState<ExamOpportunityMapping[]>(
    initialRecord?.explicitMappings?.length
      ? initialRecord.explicitMappings.map((m) => ({
          ...m,
          opportunityIds: [...m.opportunityIds],
          requiredPapers: [...m.requiredPapers],
        }))
      : []
  );
  const [verificationStatus, setVerificationStatus] = useState<ProgramExamVerificationStatus>(
    initialRecord?.verificationStatus || 'needs_review'
  );
  const [supportingEvidence, setSupportingEvidence] = useState(
    initialRecord?.supportingEvidence || ''
  );
  const [changeReason, setChangeReason] = useState('');
  const [oppFilter, setOppFilter] = useState('');
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});

  const mergedErrors = useMemo(
    () => ({ ...localErrors, ...serverFieldErrors }),
    [localErrors, serverFieldErrors]
  );

  const previewSlug = initialRecord
    ? initialRecord.slug
    : normalizeSlug(slug || officialName, 'exam');

  const filteredOpps = useMemo(() => {
    const q = oppFilter.trim().toLowerCase();
    if (!q) return publishedOpportunities.slice(0, 30);
    return publishedOpportunities
      .filter((o) =>
        `${o.title} ${o.organization} ${o.category} ${o.requiredExam || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 30);
  }, [publishedOpportunities, oppFilter]);

  const buildInput = (targetLifecycle: ProgramExamLifecycleStatus): ExamDefinitionUpsertInput => ({
    id: initialRecord?.id,
    slug: initialRecord ? initialRecord.slug : slug || normalizeSlug(officialName, 'exam'),
    officialName,
    shortTitle: shortTitle || officialName,
    aliases: splitCsv(aliasesText),
    conductingBody,
    officialWebsiteUrl,
    category,
    accent,
    badge: badge || EXAM_CATEGORY_LABELS[category],
    subtitle,
    papers: splitCsv(papersText),
    paperPlaceholder,
    acceptedScores,
    scorePlaceholder,
    qualificationYears: splitCsv(yearsText),
    validityPeriod,
    validityPlaceholder,
    disclaimer,
    supportingEvidence,
    explicitMappings,
    verificationStatus,
    lifecycleStatus: targetLifecycle,
    canonicalExamKey: initialRecord?.canonicalExamKey,
    changeReason: changeReason.trim() || undefined,
  });

  const handleSubmit = async (targetLifecycle: ProgramExamLifecycleStatus) => {
    const payload = buildInput(targetLifecycle);
    const check = validateExamDefinitionInput(payload, {
      requirePublicationReadiness: targetLifecycle === 'published',
    });
    if (!check.valid) {
      setLocalErrors(check.errors);
      return;
    }
    setLocalErrors({});
    await onSave(payload);
  };

  const addMapping = () => {
    setExplicitMappings((prev) => [
      ...prev,
      {
        id: `map-${Date.now().toString(36)}`,
        label: '',
        careerHubId: 'exam-to-career',
        opportunityIds: [],
        requiredPapers: [],
        qualificationSummary: '',
        minScoreNote: '',
        noGuaranteeNotice:
          'Meeting the examination qualification enables eligibility review only and never guarantees shortlisting or selection.',
      },
    ]);
  };

  const updateMapping = (index: number, patch: Partial<ExamOpportunityMapping>) => {
    setExplicitMappings((prev) =>
      prev.map((m, i) => (i === index ? { ...m, ...patch } : m))
    );
  };

  const toggleMappingOpp = (index: number, oppId: string) => {
    setExplicitMappings((prev) =>
      prev.map((m, i) => {
        if (i !== index) return m;
        const exists = m.opportunityIds.includes(oppId);
        return {
          ...m,
          opportunityIds: exists
            ? m.opportunityIds.filter((id) => id !== oppId)
            : [...m.opportunityIds, oppId],
        };
      })
    );
  };

  const removeMapping = (index: number) => {
    setExplicitMappings((prev) => prev.filter((_, i) => i !== index));
  };

  return (
    <div className={styles.studioRoot} data-testid="admin-exam-editor">
      <div className={styles.panelHeader}>
        <div>
          <button type="button" className={styles.ghostBtn} onClick={onCancel}>
            <ArrowLeft size={15} aria-hidden="true" />
            Back to Examinations Library
          </button>
          <h2 className={styles.heroTitle}>
            {initialRecord
              ? `Edit Examination: ${initialRecord.officialName}`
              : 'Create Examination Definition'}
          </h2>
          <p className={styles.panelSub}>
            Stable ID: <strong>{initialRecord?.id || `exam-${previewSlug}`}</strong> · Integrates
            with Exam Passport, Career Pathways, and Exam-to-Career Hub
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
          {/* Section 1: Official Exam Definition */}
          <section className={styles.panel} aria-labelledby="exam-identity-heading">
            <div className={styles.panelHeader}>
              <div>
                <h3 id="exam-identity-heading" className={styles.panelTitle}>
                  Official Examination Identity
                </h3>
                <p className={styles.panelSub}>
                  Keep TCS iON NQT strictly distinct from direct TCS company hiring drives. Never
                  invent unverified official schedules or cutoff scores.
                </p>
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div className={styles.fieldGroup}>
                <label htmlFor="exam-name" className={styles.fieldLabel}>
                  Official Examination Name *
                </label>
                <input
                  id="exam-name"
                  className={styles.input}
                  value={officialName}
                  onChange={(e) => setOfficialName(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., GATE or TCS iON NQT"
                />
                {mergedErrors.officialName && (
                  <p className={styles.fieldError}>{mergedErrors.officialName}</p>
                )}
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-short" className={styles.fieldLabel}>
                  Short Title *
                </label>
                <input
                  id="exam-short"
                  className={styles.input}
                  value={shortTitle}
                  onChange={(e) => setShortTitle(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., GATE"
                />
                {mergedErrors.shortTitle && (
                  <p className={styles.fieldError}>{mergedErrors.shortTitle}</p>
                )}
              </div>
            </div>

            <div className={styles.fieldGridThree}>
              <div className={styles.fieldGroup}>
                <label htmlFor="exam-body" className={styles.fieldLabel}>
                  Conducting Body *
                </label>
                <input
                  id="exam-body"
                  className={styles.input}
                  value={conductingBody}
                  onChange={(e) => setConductingBody(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., IISc & Participating IITs"
                />
                {mergedErrors.conductingBody && (
                  <p className={styles.fieldError}>{mergedErrors.conductingBody}</p>
                )}
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-cat" className={styles.fieldLabel}>
                  Examination Category *
                </label>
                <select
                  id="exam-cat"
                  className={styles.select}
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ExamDefinitionCategory)}
                  disabled={!canEdit}
                >
                  {Object.entries(EXAM_CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-accent" className={styles.fieldLabel}>
                  Card Accent
                </label>
                <select
                  id="exam-accent"
                  className={styles.select}
                  value={accent}
                  onChange={(e) => setAccent(e.target.value as ExamDefinitionAccent)}
                  disabled={!canEdit}
                >
                  <option value="indigo">Violet / Indigo</option>
                  <option value="cobalt">Cobalt Blue</option>
                  <option value="plum">Plum</option>
                  <option value="amber">Coral / Amber</option>
                </select>
              </div>
            </div>

            <div className={styles.fieldGridThree}>
              <div className={styles.fieldGroup}>
                <label htmlFor="exam-url" className={styles.fieldLabel}>
                  Official Website URL (HTTPS) *
                </label>
                <input
                  id="exam-url"
                  type="url"
                  className={styles.input}
                  value={officialWebsiteUrl}
                  onChange={(e) => setOfficialWebsiteUrl(e.target.value)}
                  disabled={!canEdit}
                  placeholder="https://..."
                />
                {mergedErrors.officialWebsiteUrl && (
                  <p className={styles.fieldError}>{mergedErrors.officialWebsiteUrl}</p>
                )}
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-badge" className={styles.fieldLabel}>
                  Category Badge Label
                </label>
                <input
                  id="exam-badge"
                  className={styles.input}
                  value={badge}
                  onChange={(e) => setBadge(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., National Exam"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-slug" className={styles.fieldLabel}>
                  Stable Slug {initialRecord ? '(Locked)' : ''}
                </label>
                <input
                  id="exam-slug"
                  className={styles.input}
                  value={initialRecord ? initialRecord.slug : slug}
                  onChange={(e) => setSlug(e.target.value)}
                  disabled={!canEdit || Boolean(initialRecord)}
                  placeholder="auto-generated"
                />
                {mergedErrors.slug && <p className={styles.fieldError}>{mergedErrors.slug}</p>}
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div className={styles.fieldGroup}>
                <label htmlFor="exam-aliases" className={styles.fieldLabel}>
                  Official Aliases (Comma-separated)
                </label>
                <input
                  id="exam-aliases"
                  className={styles.input}
                  value={aliasesText}
                  onChange={(e) => setAliasesText(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., Graduate Aptitude Test in Engineering"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-subtitle" className={styles.fieldLabel}>
                  Student-Facing Subtitle *
                </label>
                <input
                  id="exam-subtitle"
                  className={styles.input}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  disabled={!canEdit}
                  placeholder="Concise factual summary for Exam Passport and Hub"
                />
                {mergedErrors.subtitle && (
                  <p className={styles.fieldError}>{mergedErrors.subtitle}</p>
                )}
              </div>
            </div>
          </section>

          {/* Section 2: Papers, Scores, Years & Validity */}
          <section className={styles.panel} aria-labelledby="exam-struct-heading">
            <div className={styles.panelHeader}>
              <div>
                <h3 id="exam-struct-heading" className={styles.panelTitle}>
                  Papers, Accepted Scores, Qualification Years &amp; Validity
                </h3>
                <p className={styles.panelSub}>
                  Define only official examination papers, score formats, and validity periods backed
                  by institutional notices.
                </p>
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div className={styles.fieldGroup}>
                <label htmlFor="exam-papers" className={styles.fieldLabel}>
                  Official Papers / Variants (Comma-separated)
                </label>
                <input
                  id="exam-papers"
                  className={styles.input}
                  value={papersText}
                  onChange={(e) => setPapersText(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., CS, DA, EC, EE, ME"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-years" className={styles.fieldLabel}>
                  Recorded Qualification Years (4-digit, Comma-separated)
                </label>
                <input
                  id="exam-years"
                  className={styles.input}
                  value={yearsText}
                  onChange={(e) => setYearsText(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., 2024, 2025, 2026"
                />
                {mergedErrors.qualificationYears && (
                  <p className={styles.fieldError}>{mergedErrors.qualificationYears}</p>
                )}
              </div>
            </div>

            <div className={styles.fieldGridTwo}>
              <div className={styles.fieldGroup}>
                <label htmlFor="exam-scores" className={styles.fieldLabel}>
                  Accepted Score Format *
                </label>
                <input
                  id="exam-scores"
                  className={styles.input}
                  value={acceptedScores}
                  onChange={(e) => setAcceptedScores(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., GATE Score (0 to 1000) and All India Rank"
                />
                {mergedErrors.acceptedScores && (
                  <p className={styles.fieldError}>{mergedErrors.acceptedScores}</p>
                )}
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-validity" className={styles.fieldLabel}>
                  Score Validity Period *
                </label>
                <input
                  id="exam-validity"
                  className={styles.input}
                  value={validityPeriod}
                  onChange={(e) => setValidityPeriod(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., 3 years from result declaration"
                />
                {mergedErrors.validityPeriod && (
                  <p className={styles.fieldError}>{mergedErrors.validityPeriod}</p>
                )}
              </div>
            </div>

            <div className={styles.fieldGridThree}>
              <div className={styles.fieldGroup}>
                <label htmlFor="exam-paper-ph" className={styles.fieldLabel}>
                  Passport Paper Hint
                </label>
                <input
                  id="exam-paper-ph"
                  className={styles.input}
                  value={paperPlaceholder}
                  onChange={(e) => setPaperPlaceholder(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., CS, DA, EC"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-score-ph" className={styles.fieldLabel}>
                  Passport Score Hint
                </label>
                <input
                  id="exam-score-ph"
                  className={styles.input}
                  value={scorePlaceholder}
                  onChange={(e) => setScorePlaceholder(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., 742 / 1000 · AIR 518"
                />
              </div>

              <div className={styles.fieldGroup}>
                <label htmlFor="exam-val-ph" className={styles.fieldLabel}>
                  Passport Validity Hint
                </label>
                <input
                  id="exam-val-ph"
                  className={styles.input}
                  value={validityPlaceholder}
                  onChange={(e) => setValidityPlaceholder(e.target.value)}
                  disabled={!canEdit}
                  placeholder="e.g., Valid 3 years"
                />
              </div>
            </div>

            <div className={styles.fieldGroup}>
              <label htmlFor="exam-disclaimer" className={styles.fieldLabel}>
                Truthful Student Disclaimer *
              </label>
              <textarea
                id="exam-disclaimer"
                className={styles.textarea}
                value={disclaimer}
                onChange={(e) => setDisclaimer(e.target.value)}
                disabled={!canEdit}
              />
              {mergedErrors.disclaimer && (
                <p className={styles.fieldError}>{mergedErrors.disclaimer}</p>
              )}
            </div>
          </section>

          {/* Section 3: Explicit Exam-to-Opportunity Mappings */}
          <section className={styles.panel} aria-labelledby="exam-mappings-heading">
            <div className={styles.panelHeader}>
              <div>
                <h3 id="exam-mappings-heading" className={styles.panelTitle}>
                  Explicit Examination-to-Opportunity Mappings ({explicitMappings.length})
                </h3>
                <p className={styles.panelSub}>
                  Link this examination explicitly to relevant career hubs, required papers, and
                  live verified opportunities. Every mapping must state clearly that qualification
                  never guarantees selection.
                </p>
              </div>
              {canEdit && (
                <button type="button" className={styles.secondaryBtn} onClick={addMapping}>
                  <Plus size={15} aria-hidden="true" />
                  Add Explicit Mapping
                </button>
              )}
            </div>

            {explicitMappings.length === 0 ? (
              <div className={styles.subCard}>
                <span className={styles.fieldHint}>
                  No explicit mappings added yet. Add a mapping to link specific published
                  opportunities and career hubs to this examination.
                </span>
              </div>
            ) : (
              <>
                <div className={styles.fieldGroup}>
                  <label htmlFor="exam-opp-filter" className={styles.fieldLabel}>
                    Filter Published Catalogue Opportunities ({publishedOpportunities.length} live)
                  </label>
                  <input
                    id="exam-opp-filter"
                    className={styles.input}
                    value={oppFilter}
                    onChange={(e) => setOppFilter(e.target.value)}
                    placeholder="Filter opportunities by title, organization, or exam..."
                  />
                </div>

                {explicitMappings.map((mapping, idx) => (
                  <div key={mapping.id || idx} className={styles.subCard}>
                    <div className={styles.subCardTop}>
                      <span className={styles.subCardLabel}>
                        <Link2 size={14} className="inline mr-1" aria-hidden="true" />
                        Mapping #{idx + 1} · {mapping.opportunityIds.length} linked listing(s)
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          className={styles.ghostBtn}
                          onClick={() => removeMapping(idx)}
                          aria-label={`Remove mapping ${idx + 1}`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Remove
                        </button>
                      )}
                    </div>

                    <div className={styles.fieldGridTwo}>
                      <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Pathway Label *</label>
                        <input
                          className={styles.input}
                          value={mapping.label}
                          onChange={(e) => updateMapping(idx, { label: e.target.value })}
                          disabled={!canEdit}
                          placeholder="e.g., PSU Technical Executive Hiring via GATE CS"
                        />
                        {mergedErrors[`mapping_${idx}_label`] && (
                          <p className={styles.fieldError}>
                            {mergedErrors[`mapping_${idx}_label`]}
                          </p>
                        )}
                      </div>

                      <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>Target Career Hub *</label>
                        <select
                          className={styles.select}
                          value={mapping.careerHubId}
                          onChange={(e) =>
                            updateMapping(idx, { careerHubId: e.target.value as CareerHubId })
                          }
                          disabled={!canEdit}
                        >
                          {HUB_OPTIONS.map((hubId) => (
                            <option key={hubId} value={hubId}>
                              {CAREER_HUBS[hubId].title}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className={styles.fieldGridTwo}>
                      <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>
                          Relevant Papers (Comma-separated)
                        </label>
                        <input
                          className={styles.input}
                          value={mapping.requiredPapers.join(', ')}
                          onChange={(e) =>
                            updateMapping(idx, { requiredPapers: splitCsv(e.target.value) })
                          }
                          disabled={!canEdit}
                          placeholder="e.g., CS, DA"
                        />
                      </div>

                      <div className={styles.fieldGroup}>
                        <label className={styles.fieldLabel}>
                          Published Score Note (Optional, Never Invented)
                        </label>
                        <input
                          className={styles.input}
                          value={mapping.minScoreNote || ''}
                          onChange={(e) => updateMapping(idx, { minScoreNote: e.target.value })}
                          disabled={!canEdit}
                          placeholder="Leave blank if cutoffs vary per organizer notice"
                        />
                      </div>
                    </div>

                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>Qualification Notes *</label>
                      <input
                        className={styles.input}
                        value={mapping.qualificationSummary}
                        onChange={(e) =>
                          updateMapping(idx, { qualificationSummary: e.target.value })
                        }
                        disabled={!canEdit}
                        placeholder="Factual description of how this exam connects to these roles"
                      />
                      {mergedErrors[`mapping_${idx}_qualificationSummary`] && (
                        <p className={styles.fieldError}>
                          {mergedErrors[`mapping_${idx}_qualificationSummary`]}
                        </p>
                      )}
                    </div>

                    <div className={styles.fieldGroup}>
                      <label className={styles.fieldLabel}>No-Guarantee Guardrail Notice *</label>
                      <input
                        className={styles.input}
                        value={mapping.noGuaranteeNotice}
                        onChange={(e) =>
                          updateMapping(idx, { noGuaranteeNotice: e.target.value })
                        }
                        disabled={!canEdit}
                      />
                      {mergedErrors[`mapping_${idx}_noGuaranteeNotice`] && (
                        <p className={styles.fieldError}>
                          {mergedErrors[`mapping_${idx}_noGuaranteeNotice`]}
                        </p>
                      )}
                    </div>

                    <div className={styles.fieldGroup}>
                      <span className={styles.fieldLabel}>
                        Linked Published Opportunities ({mapping.opportunityIds.length} selected)
                      </span>
                      <div className={styles.oppPickerBox}>
                        {filteredOpps.length === 0 ? (
                          <span className={styles.fieldHint}>
                            No live published opportunities match the current filter.
                          </span>
                        ) : (
                          filteredOpps.map((opp) => {
                            const checked = mapping.opportunityIds.includes(opp.id);
                            return (
                              <label key={opp.id} className={styles.oppOption}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!canEdit}
                                  onChange={() => toggleMappingOpp(idx, opp.id)}
                                />
                                <span>
                                  <strong>{opp.title}</strong> ({opp.organization}) ·{' '}
                                  {opp.category}
                                </span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </>
            )}
          </section>
        </div>

        {/* Right Sidebar */}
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
              <label htmlFor="exam-verif" className={styles.fieldLabel}>
                Verification Status *
              </label>
              <select
                id="exam-verif"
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
              <label htmlFor="exam-evidence" className={styles.fieldLabel}>
                Supporting Evidence (Required to Publish)
              </label>
              <textarea
                id="exam-evidence"
                className={styles.textarea}
                value={supportingEvidence}
                onChange={(e) => setSupportingEvidence(e.target.value)}
                disabled={!canEdit}
                placeholder="Official information brochure URL, portal citation, or conducting authority announcement"
              />
              {mergedErrors.supportingEvidence && (
                <p className={styles.fieldError}>{mergedErrors.supportingEvidence}</p>
              )}
            </div>

            <div className={styles.fieldGroup}>
              <label htmlFor="exam-change-reason" className={styles.fieldLabel}>
                Revision Summary Note
              </label>
              <input
                id="exam-change-reason"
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
                    Save &amp; Publish Definition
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
                          changeReason.trim() || 'Archived from Program & Exam Studio'
                        )
                      }
                    >
                      Archive Examination
                    </button>
                  )}
              </div>
            )}

            {initialRecord?.lifecycleStatus === 'published' && (
              <a
                href="/careers/exam-to-career"
                target="_blank"
                rel="noopener noreferrer"
                className={styles.ghostBtn}
              >
                Open Exam-to-Career Hub
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
          </section>

          <section className={styles.panel}>
            <div className={styles.guardrailBar}>
              <ShieldAlert size={17} className={styles.guardrailIcon} aria-hidden="true" />
              <span>
                Published definitions hydrate the Student Exam Passport and Exam-to-Career Hub while
                preserving self-reported score disclaimers.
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
