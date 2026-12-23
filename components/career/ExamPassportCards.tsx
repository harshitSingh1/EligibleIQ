'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Award,
  Check,
  Edit3,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ExamQualificationRecord, OpportunityRecord } from '@/lib/opportunities-data';
import {
  EXAM_FIELD_LIMITS,
  EXAM_PASSPORT_MAX_RECORDS,
  EXAM_PASSPORT_PRESETS,
  examKey,
  mergeExamPresetsWithDefinitions,
  resolveExamPresetMeta,
  syncExamPassportFields,
} from '@/lib/passport/exam-passport';
import {
  examMatchesWithDefinitions,
  verifiedExplorerRecords,
} from '@/lib/discovery/student-pathways';
import { toExamPresetMeta, type PublicExamDefinition } from '@/lib/programs-exams/types';
import styles from './ExamPassport.module.css';

export function usePublishedExamDefinitions(): PublicExamDefinition[] {
  const [definitions, setDefinitions] = useState<PublicExamDefinition[]>([]);

  useEffect(() => {
    if (typeof fetch !== 'function') return;
    let active = true;
    fetch('/api/v1/programs-exams', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!active) return;
        const list = payload?.data?.exams;
        if (Array.isArray(list)) {
          setDefinitions(list as PublicExamDefinition[]);
        }
      })
      .catch(() => {
        // Fallback silently to canonical EXAM_PASSPORT_PRESETS
      });
    return () => {
      active = false;
    };
  }, []);

  return definitions;
}

export interface ExamPassportEditorProps {
  qualifiedExams: string[];
  examQualifications?: ExamQualificationRecord[];
  validationErrors?: Record<string, string>;
  onChange: (next: {
    qualifiedExams: string[];
    examQualifications: ExamQualificationRecord[];
  }) => void;
}

export function ExamPassportEditor({
  qualifiedExams,
  examQualifications,
  validationErrors = {},
  onChange,
}: ExamPassportEditorProps) {
  const [customExamName, setCustomExamName] = useState('');
  const publishedDefinitions = usePublishedExamDefinitions();

  const availablePresets = useMemo(
    () =>
      publishedDefinitions.length > 0
        ? mergeExamPresetsWithDefinitions(publishedDefinitions.map(toExamPresetMeta))
        : EXAM_PASSPORT_PRESETS,
    [publishedDefinitions]
  );

  const records = useMemo(
    () => syncExamPassportFields({ qualifiedExams, examQualifications }).examQualifications,
    [qualifiedExams, examQualifications]
  );

  const selectedKeys = useMemo(() => new Set(records.map((r) => examKey(r.exam))), [records]);

  const emit = (nextRecords: ExamQualificationRecord[]) => {
    const synced = syncExamPassportFields({
      examQualifications: nextRecords,
      qualifiedExams: nextRecords.map((r) => r.exam),
    });
    onChange(synced);
  };

  const togglePreset = (examName: string) => {
    const key = examKey(examName);
    if (selectedKeys.has(key)) {
      emit(records.filter((r) => examKey(r.exam) !== key));
      return;
    }
    if (records.length >= EXAM_PASSPORT_MAX_RECORDS) return;
    emit([...records, { exam: examName }]);
  };

  const addCustomExam = () => {
    const cleaned = customExamName.trim().slice(0, EXAM_FIELD_LIMITS.exam);
    if (!cleaned) return;
    const key = examKey(cleaned);
    if (!key) return;
    if (selectedKeys.has(key) || records.length >= EXAM_PASSPORT_MAX_RECORDS) {
      setCustomExamName('');
      return;
    }
    emit([...records, { exam: cleaned }]);
    setCustomExamName('');
  };

  const updateRecordField = (
    index: number,
    field: 'paper' | 'score' | 'year' | 'validity',
    value: string
  ) => {
    const next = records.map((rec, i) => {
      if (i !== index) return rec;
      const updated: ExamQualificationRecord = { ...rec };
      if (value === '') {
        delete updated[field];
      } else {
        updated[field] = value;
      }
      return updated;
    });
    // Preserve in-progress typing directly without stripping trailing spaces mid-keystroke
    onChange({
      qualifiedExams: next.map((r) => r.exam),
      examQualifications: next,
    });
  };

  const removeRecord = (index: number) => {
    emit(records.filter((_, i) => i !== index));
  };

  return (
    <div className={styles.wrapper} data-testid="exam-passport-editor">
      <div className={styles.headerRow}>
        <div className={styles.headingGroup}>
          <span className={styles.eyebrow}>
            <Award className="w-3.5 h-3.5" aria-hidden="true" />
            Exam Passport · Optional
          </span>
          <h3 className={styles.title}>
            Self-reported <span className={styles.titleAccent}>scorecards</span> &amp; exam records
          </h3>
          <p className={styles.subtitle}>
            Record GATE, TCS iON NQT, NET, CAT, or other exam details privately in your profile.
            Score, paper, year, and validity stay optional and under your control.
          </p>
        </div>
      </div>

      <div className={styles.guardrailNote} role="note">
        <ShieldAlert className={`w-4 h-4 ${styles.guardrailIcon}`} aria-hidden="true" />
        <span>
          <strong>Self-reported only:</strong> EligibleIQ does not independently verify exam scores
          or guarantee selection. <strong>TCS iON NQT</strong> is an independent assessment
          scorecard and is kept strictly separate from direct <strong>TCS NQT</strong> company
          hiring drives.
        </span>
      </div>

      <div className={styles.presetSection}>
        <span className={styles.presetLabel}>
          Select exams ({records.length}/{EXAM_PASSPORT_MAX_RECORDS})
        </span>
        <div className={styles.presetGrid} role="group" aria-label="Common exam presets">
          {availablePresets.map((preset) => {
            const active = selectedKeys.has(examKey(preset.exam));
            return (
              <button
                key={preset.exam}
                type="button"
                aria-pressed={active}
                disabled={!active && records.length >= EXAM_PASSPORT_MAX_RECORDS}
                onClick={() => togglePreset(preset.exam)}
                className={`${styles.presetButton} ${active ? styles.presetButtonActive : ''}`}
                data-testid={`exam-preset-${examKey(preset.exam).replace(/\s+/g, '-')}`}
              >
                {active ? (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{preset.shortTitle}</span>
                <span className={styles.presetBadge}>{preset.badge}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.customAddRow}>
          <input
            type="text"
            value={customExamName}
            maxLength={EXAM_FIELD_LIMITS.exam}
            onChange={(e) => setCustomExamName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomExam();
              }
            }}
            placeholder="Add another exam (e.g., JAM, NIMCET, UPSC ESE, AMCAT)..."
            aria-label="Add custom exam name"
            className={styles.customInput}
            data-testid="exam-passport-custom-input"
          />
          <button
            type="button"
            onClick={addCustomExam}
            disabled={!customExamName.trim() || records.length >= EXAM_PASSPORT_MAX_RECORDS}
            className={styles.customAddButton}
            data-testid="exam-passport-custom-add"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Add Exam Card
          </button>
        </div>

        {validationErrors.examQualifications && (
          <p className={styles.fieldError} role="alert">
            {validationErrors.examQualifications}
          </p>
        )}
      </div>

      {records.length === 0 ? (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>No exam scorecards added yet</p>
          <p className={styles.emptyCopy}>
            Leave this empty if you have not taken a national or employability exam. Missing exams
            are never assumed, and you can add or remove cards at any time.
          </p>
        </div>
      ) : (
        <div className={styles.cardsGrid}>
          {records.map((rec, index) => {
            const meta = resolveExamPresetMeta(rec.exam, availablePresets);
            const slug = examKey(rec.exam).replace(/\s+/g, '-');
            const examErr = validationErrors[`exam_${index}_exam`];
            const paperErr = validationErrors[`exam_${index}_paper`];
            const scoreErr = validationErrors[`exam_${index}_score`];
            const yearErr = validationErrors[`exam_${index}_year`];
            const validityErr = validationErrors[`exam_${index}_validity`];

            return (
              <article
                key={`${slug}-${index}`}
                className={styles.card}
                data-accent={meta.accent}
                data-testid={`exam-card-edit-${slug}`}
              >
                <div className={styles.cardTop}>
                  <div className={styles.cardIdentity}>
                    <div className={styles.cardBadges}>
                      <span className={styles.cardTag}>{meta.badge}</span>
                      <span className={styles.selfReportedTag}>Self-reported</span>
                    </div>
                    <h4 className={styles.cardTitle}>{rec.exam}</h4>
                    <p className={styles.cardSubtitle}>{meta.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeRecord(index)}
                    aria-label={`Remove ${rec.exam} card`}
                    className={styles.removeButton}
                    data-testid={`exam-card-remove-${slug}`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {examErr && (
                  <p className={styles.fieldError} role="alert">
                    {examErr}
                  </p>
                )}

                <div className={styles.fieldsGrid}>
                  <div className={styles.fieldGroup}>
                    <label htmlFor={`ep-paper-${slug}-${index}`} className={styles.fieldLabel}>
                      {meta.paperLabel}
                    </label>
                    <input
                      id={`ep-paper-${slug}-${index}`}
                      type="text"
                      maxLength={EXAM_FIELD_LIMITS.paper}
                      value={rec.paper || ''}
                      onChange={(e) => updateRecordField(index, 'paper', e.target.value)}
                      placeholder={meta.paperPlaceholder}
                      className={styles.fieldInput}
                    />
                    {paperErr && (
                      <p className={styles.fieldError} role="alert">
                        {paperErr}
                      </p>
                    )}
                  </div>

                  <div className={styles.fieldGroup}>
                    <label htmlFor={`ep-score-${slug}-${index}`} className={styles.fieldLabel}>
                      {meta.scoreLabel}
                    </label>
                    <input
                      id={`ep-score-${slug}-${index}`}
                      type="text"
                      maxLength={EXAM_FIELD_LIMITS.score}
                      value={rec.score || ''}
                      onChange={(e) => updateRecordField(index, 'score', e.target.value)}
                      placeholder={meta.scorePlaceholder}
                      className={styles.fieldInput}
                    />
                    {scoreErr && (
                      <p className={styles.fieldError} role="alert">
                        {scoreErr}
                      </p>
                    )}
                  </div>

                  <div className={styles.fieldGroup}>
                    <label htmlFor={`ep-year-${slug}-${index}`} className={styles.fieldLabel}>
                      Exam Year (YYYY)
                    </label>
                    <input
                      id={`ep-year-${slug}-${index}`}
                      type="text"
                      inputMode="numeric"
                      maxLength={EXAM_FIELD_LIMITS.year}
                      value={rec.year || ''}
                      onChange={(e) => updateRecordField(index, 'year', e.target.value)}
                      placeholder={meta.yearPlaceholder}
                      className={styles.fieldInput}
                    />
                    {yearErr && (
                      <p className={styles.fieldError} role="alert">
                        {yearErr}
                      </p>
                    )}
                  </div>

                  <div className={styles.fieldGroup}>
                    <label htmlFor={`ep-validity-${slug}-${index}`} className={styles.fieldLabel}>
                      {meta.validityLabel}
                    </label>
                    <input
                      id={`ep-validity-${slug}-${index}`}
                      type="text"
                      maxLength={EXAM_FIELD_LIMITS.validity}
                      value={rec.validity || ''}
                      onChange={(e) => updateRecordField(index, 'validity', e.target.value)}
                      placeholder={meta.validityPlaceholder}
                      className={styles.fieldInput}
                    />
                    {validityErr && (
                      <p className={styles.fieldError} role="alert">
                        {validityErr}
                      </p>
                    )}
                  </div>
                </div>

                <p className={styles.cardDisclaimer}>{meta.disclaimer}</p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface ExamPassportOverviewProps {
  qualifiedExams: string[];
  examQualifications?: ExamQualificationRecord[];
  opportunities: OpportunityRecord[];
  onManageExams?: () => void;
}

export function ExamPassportOverview({
  qualifiedExams,
  examQualifications,
  opportunities,
  onManageExams,
}: ExamPassportOverviewProps) {
  const publishedDefinitions = usePublishedExamDefinitions();
  const availablePresets = useMemo(
    () => mergeExamPresetsWithDefinitions(publishedDefinitions.map(toExamPresetMeta)),
    [publishedDefinitions]
  );
  const records = useMemo(
    () => syncExamPassportFields({ qualifiedExams, examQualifications }).examQualifications,
    [qualifiedExams, examQualifications]
  );

  const verifiedMatches = useMemo(() => {
    const names = records.map((r) => r.exam);
    if (names.length === 0) return [];
    return verifiedExplorerRecords(opportunities)
      .filter((opp) => examMatchesWithDefinitions(opp, names, publishedDefinitions))
      .slice(0, 6);
  }, [opportunities, records, publishedDefinitions]);

  return (
    <div className={styles.wrapper} data-testid="exam-passport-overview">
      <div className={styles.headerRow}>
        <div className={styles.headingGroup}>
          <span className={styles.eyebrow}>
            <Award className="w-3.5 h-3.5" aria-hidden="true" />
            Exam Passport
          </span>
          <h3 className={styles.title}>
            Qualification <span className={styles.titleAccent}>cards</span> &amp; exam-linked routes
          </h3>
          <p className={styles.subtitle}>
            Self-reported exam details saved in your private passport. Never independently verified
            by EligibleIQ.
          </p>
        </div>

        {onManageExams && (
          <button
            type="button"
            onClick={onManageExams}
            className={styles.manageButton}
            data-testid="exam-passport-manage-btn"
          >
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            {records.length > 0 ? 'Edit Exam Cards' : 'Add Exam Cards'}
          </button>
        )}
      </div>

      {records.length === 0 ? (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>No exam qualifications recorded</p>
          <p className={styles.emptyCopy}>
            Add GATE, TCS iON NQT, UGC NET, CSIR NET, CAT, or another competitive exam if you hold
            a scorecard. Official cutoff and validity checks always remain with the organizer.
          </p>
          <div className={styles.actionBar}>
            <Link href="/careers/exam-to-career" className={styles.actionLink}>
              Explore Exam-to-Career Hub <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link href="/eligibility-explorer" className={styles.actionLink}>
              Open Eligibility Explorer <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.cardsGrid}>
            {records.map((rec, index) => {
              const meta = resolveExamPresetMeta(rec.exam, availablePresets);
              const slug = examKey(rec.exam).replace(/\s+/g, '-');

              return (
                <article
                  key={`${slug}-${index}`}
                  className={styles.card}
                  data-accent={meta.accent}
                  data-testid={`exam-card-view-${slug}`}
                >
                  <div className={styles.cardTop}>
                    <div className={styles.cardIdentity}>
                      <div className={styles.cardBadges}>
                        <span className={styles.cardTag}>{meta.badge}</span>
                        <span className={styles.selfReportedTag}>
                          Self-reported · Unverified
                        </span>
                      </div>
                      <h4 className={styles.cardTitle}>{rec.exam}</h4>
                    </div>
                    <Sparkles
                      className={`w-4 h-4 ${styles.cardSparkle}`}
                      aria-hidden="true"
                    />
                  </div>

                  <div className={styles.metaGrid}>
                    <div className={styles.metaCell}>
                      <div className={styles.metaLabel}>Paper / Track</div>
                      <div
                        className={`${styles.metaValue} ${!rec.paper ? styles.metaValueMuted : ''}`}
                      >
                        {rec.paper || 'Not specified'}
                      </div>
                    </div>
                    <div className={styles.metaCell}>
                      <div className={styles.metaLabel}>Score / Rank</div>
                      <div
                        className={`${styles.metaValue} ${!rec.score ? styles.metaValueMuted : ''}`}
                      >
                        {rec.score || 'Not specified'}
                      </div>
                    </div>
                    <div className={styles.metaCell}>
                      <div className={styles.metaLabel}>Exam Year</div>
                      <div
                        className={`${styles.metaValue} ${!rec.year ? styles.metaValueMuted : ''}`}
                      >
                        {rec.year || 'Not specified'}
                      </div>
                    </div>
                    <div className={styles.metaCell}>
                      <div className={styles.metaLabel}>Validity</div>
                      <div
                        className={`${styles.metaValue} ${!rec.validity ? styles.metaValueMuted : ''}`}
                      >
                        {rec.validity || 'Check official notice'}
                      </div>
                    </div>
                  </div>

                  <p className={styles.cardDisclaimer}>{meta.disclaimer}</p>
                </article>
              );
            })}
          </div>

          <div className={styles.matchesPanel}>
            <div className={styles.matchesHeader}>
              <h4 className={styles.matchesTitle}>
                Live exam-name matches ({verifiedMatches.length})
              </h4>
              <span className={styles.selfReportedTag}>
                Exam-name matches only · Other eligibility rules still apply
              </span>
            </div>

            {verifiedMatches.length > 0 ? (
              <div className={styles.matchesList}>
                {verifiedMatches.map((opp) => (
                  <Link
                    key={opp.id}
                    href={`/opportunities/${encodeURIComponent(opp.slug || opp.id)}`}
                    className={styles.matchLinkCard}
                  >
                    <span>
                      {opp.title}
                      <span className={styles.matchMeta}>
                        {opp.organization} · Requires {opp.requiredExam}
                      </span>
                    </span>
                    <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            ) : (
              <p className={styles.emptyCopy}>
                No currently published live listings in the verified catalogue explicitly name your
                recorded exams. You can still explore exam-linked career guides below.
              </p>
            )}

            <div className={styles.actionBar}>
              <Link href="/careers/exam-to-career" className={styles.actionLink}>
                Explore Exam-to-Career Hub <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <Link href="/eligibility-explorer" className={styles.actionLink}>
                Test Requirements in Eligibility Explorer{' '}
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
