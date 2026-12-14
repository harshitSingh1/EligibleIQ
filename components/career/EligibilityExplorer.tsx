'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Award,
  Briefcase,
  Calendar,
  CheckCircle2,
  Code2,
  Compass,
  GraduationCap,
  HelpCircle,
  Lock,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import ExperienceState from '@/components/ExperienceState';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import { ThemeToggle } from '@/components/ThemeToggle';
import { EligibilityExplorerHeroVector } from '@/components/career/StudentToolsIllustrations';
import {
  PATHWAY_DEGREES,
  explorerResults,
  verifiedExplorerRecords,
} from '@/lib/discovery/student-pathways';
import {
  PROGRAMS,
  getProgramConditionLabel,
  getProgramOutcomeLabel,
  selectRelevantProgramsForProfile,
} from '@/lib/discovery/program-directory';
import {
  ACADEMIC_STAGES,
  EXAM_OPTIONS,
  type AcademicStage,
  type OpportunityRecord,
  type StudentProfile,
} from '@/lib/opportunities-data';
import type { PublicRecurringProgram } from '@/lib/programs-exams/types';
import styles from './StudentTools.module.css';

const QUICK_YEARS = ['2025', '2026', '2027', '2028', '2029', '2030'] as const;
const QUICK_SKILLS = [
  'Python',
  'SQL',
  'TypeScript',
  'React',
  'Java',
  'C++',
  'Git',
  'Data Structures',
  'Machine Learning',
] as const;

const EXPERIENCE_PRESETS = [
  { value: '', label: 'Not specified (Skip)' },
  { value: '0', label: '0 mo (Fresher)' },
  { value: '6', label: '6 months' },
  { value: '12', label: '12 months' },
  { value: '24', label: '24 months' },
] as const;

type StatusFilter =
  | 'all'
  | 'Eligible'
  | 'Potential match / Needs confirmation'
  | 'Not eligible';

export default function EligibilityExplorer({
  records,
  unavailable,
  programs = PROGRAMS,
}: {
  records: OpportunityRecord[];
  unavailable: boolean;
  programs?: readonly PublicRecurringProgram[];
}) {
  const router = useRouter();
  const [degree, setDegree] = useState('');
  const [year, setYear] = useState('');
  const [stage, setStage] = useState<AcademicStage>('Final Year');
  const [experience, setExperience] = useState('');
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [customSkills, setCustomSkills] = useState('');
  const [exams, setExams] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');

  const liveRecords = useMemo(() => verifiedExplorerRecords(records), [records]);

  const examOptions = useMemo(() => {
    const base = [
      'TCS iON NQT',
      'GATE',
      'UGC NET',
      'CSIR NET',
      ...EXAM_OPTIONS.filter((x) => x !== 'UGC NET / CSIR NET'),
      ...liveRecords
        .map((o) => o.requiredExam)
        .filter((x) => x && !/^(none|unknown|n\/a|not specified)$/i.test(x)),
    ];
    return Array.from(new Set(base));
  }, [liveRecords]);

  const invalidate = () => {
    setSubmitted(false);
    setValidationMessage(null);
  };

  const toggleSkill = (skill: string) => {
    setSelectedSkills((prev) =>
      prev.includes(skill) ? prev.filter((item) => item !== skill) : [...prev, skill]
    );
    invalidate();
  };

  const toggleExam = (exam: string) => {
    setExams((prev) =>
      prev.includes(exam) ? prev.filter((item) => item !== exam) : [...prev, exam]
    );
    invalidate();
  };

  const mergedSkills = useMemo(() => {
    const typed = customSkills
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set([...selectedSkills, ...typed]));
  }, [selectedSkills, customSkills]);

  const runCheck = () => {
    const parsedYear = Number(year);
    if (!degree) {
      setValidationMessage('Choose your degree qualification to run a requirement check.');
      return;
    }
    if (!year.trim() || !Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > 2100) {
      setValidationMessage('Select or enter a valid 4-digit graduation year (1990–2100).');
      return;
    }
    if (experience.trim() !== '') {
      const expNum = Number(experience);
      if (Number.isNaN(expNum) || expNum < 0 || expNum > 600) {
        setValidationMessage('Enter experience between 0 and 600 months, or leave it unspecified.');
        return;
      }
    }
    setValidationMessage(null);
    setFilter('all');
    setSubmitted(true);
  };

  const resetAll = () => {
    setDegree('');
    setYear('');
    setStage('Final Year');
    setExperience('');
    setSelectedSkills([]);
    setCustomSkills('');
    setExams([]);
    setFilter('all');
    setSubmitted(false);
    setValidationMessage(null);
  };

  const previewProfile: StudentProfile = useMemo(
    () => ({
      uid: 'eligibility-preview',
      displayName: '',
      email: '',
      degree,
      graduationYear: Number(year),
      academicStage: stage,
      branch: '',
      institution: '',
      experienceMonths: experience.trim() === '' ? Number.NaN : Number(experience),
      skills: mergedSkills,
      qualifiedExams: exams,
      interests: [],
      preferredLocations: [],
      preferredWorkModes: [],
      digestFrequency: 'Paused',
      quietHours: '',
      followedPrograms: [],
      hiddenOpportunityIds: [],
      onboardingCompleted: false,
    }),
    [degree, year, stage, experience, mergedSkills, exams]
  );

  const results = useMemo(() => {
    if (!submitted || unavailable) return null;
    return explorerResults(records, previewProfile);
  }, [submitted, unavailable, records, previewProfile]);

  const matchingPrograms = useMemo(() => {
    if (!submitted) return [];
    return selectRelevantProgramsForProfile(programs, previewProfile).slice(0, 6);
  }, [submitted, programs, previewProfile]);

  const filteredResults = useMemo(() => {
    if (!results) return [];
    return results.filter((r) => filter === 'all' || r.assessment.status === filter);
  }, [results, filter]);

  const statusCounts = useMemo(() => {
    if (!results) return { all: 0, eligible: 0, confirm: 0, mismatch: 0 };
    return {
      all: results.length,
      eligible: results.filter((r) => r.assessment.status === 'Eligible').length,
      confirm: results.filter(
        (r) => r.assessment.status === 'Potential match / Needs confirmation'
      ).length,
      mismatch: results.filter((r) => r.assessment.status === 'Not eligible').length,
    };
  }, [results]);

  return (
    <div className={styles.shell} data-surface="eligibility">
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      <header className={styles.header}>
        <BrandLogo href="/" size="sm" />
        <nav className={styles.headerNav} aria-label="Primary discovery navigation">
          <Link href="/careers/freshers" className={styles.headerLink}>
            Career hubs
          </Link>
          <Link href="/programs" className={styles.headerLink}>
            Programs
          </Link>
          <Link href="/institutions" className={styles.headerLink}>
            Institutions
          </Link>
          <Link href="/career-pathways" className={styles.headerLink}>
            Pathways
          </Link>
          <Link
            href="/eligibility-explorer"
            aria-current="page"
            className={`${styles.headerLink} ${styles.headerLinkActive}`}
          >
            Eligibility
          </Link>
        </nav>
        <div className={styles.headerRight}>
          <ThemeToggle />
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className={styles.main}>
        <section className={styles.hero} aria-labelledby="eligibility-hero-title">
          <div>
            <span className={styles.eyebrow}>
              <SlidersHorizontal size={15} aria-hidden="true" />
              Eligibility Explorer
            </span>
            <h1 id="eligibility-hero-title" className={styles.heroTitle}>
              Find your <em>fit.</em>
            </h1>
            <p className={styles.heroLead}>
              Compare your degree, graduation batch, skills, and self-reported exams against
              published requirements - without saving anything or assuming missing qualifications.
            </p>
            <div className={styles.heroActions}>
              <a href="#eligibility-check" className={styles.primaryCta}>
                Start quick check
                <ArrowRight size={17} aria-hidden="true" />
              </a>
              <Link href="/?tab=passport&section=skills" className={styles.secondaryCta}>
                Open saved Exam Passport
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            </div>
            <div className={styles.heroMetrics}>
              <div className={styles.metricItem}>
                <span className={styles.metricValue}>
                  {unavailable ? 'Unavailable' : liveRecords.length}
                </span>
                <span className={styles.metricLabel}>
                  {unavailable ? 'Live catalogue status' : 'Verified open records'}
                </span>
              </div>
              <div className={styles.metricItem}>
                <span className={styles.metricValue}>Rule-by-rule</span>
                <span className={styles.metricLabel}>Canonical eligibility engine</span>
              </div>
              <div className={styles.metricItem}>
                <span className={styles.metricValue}>Private</span>
                <span className={styles.metricLabel}>Temporary in-browser preview</span>
              </div>
            </div>
          </div>

          <div className={styles.stage}>
            <EligibilityExplorerHeroVector />
            <span className={styles.stageCaption}>
              <Lock size={14} aria-hidden="true" />
              Zero assumptions on skipped fields
            </span>
          </div>
        </section>

        <section
          id="eligibility-check"
          className={styles.section}
          aria-labelledby="questionnaire-title"
        >
          <div className={styles.sectionHeader}>
            <div>
              <span className={styles.sectionKicker}>Compact Visual Questionnaire</span>
              <h2 id="questionnaire-title" className={styles.sectionTitle}>
                Tap what applies, <em>skip what does not.</em>
              </h2>
              <p className={styles.sectionSub}>
                Unanswered optional items remain unverified and are flagged for manual
                confirmation instead of being guessed.
              </p>
            </div>
            <button type="button" className={styles.resetBtn} onClick={resetAll}>
              <RotateCcw size={15} aria-hidden="true" />
              Clear answers
            </button>
          </div>

          <form
            className={styles.questionnaireCard}
            onSubmit={(e) => {
              e.preventDefault();
              runCheck();
            }}
            noValidate
          >
            <div className={styles.stepBlocks}>
              <div className={styles.stepBlock}>
                <div className={styles.stepHeading}>
                  <div className={styles.stepTitleRow}>
                    <span className={styles.stepNumber}>01</span>
                    <h3 className={styles.stepTitle}>Degree qualification</h3>
                  </div>
                  <GraduationCap size={18} className={styles.noticeIcon} aria-hidden="true" />
                </div>
                <p className={styles.stepHint}>Required. Pick your current or completed degree.</p>
                <div
                  className={styles.selectorGrid}
                  role="group"
                  aria-label="Degree qualification"
                >
                  {PATHWAY_DEGREES.filter((d) => d !== 'Other').map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={styles.selectorButton}
                      aria-pressed={degree === d}
                      onClick={() => {
                        setDegree(d);
                        invalidate();
                      }}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.stepBlock}>
                <div className={styles.stepHeading}>
                  <div className={styles.stepTitleRow}>
                    <span className={styles.stepNumber}>02</span>
                    <h3 className={styles.stepTitle}>Graduation year</h3>
                  </div>
                  <Calendar size={18} className={styles.noticeIcon} aria-hidden="true" />
                </div>
                <p className={styles.stepHint}>Required. Tap a batch year or enter an exact year.</p>
                <div
                  className={styles.selectorGrid}
                  role="group"
                  aria-label="Quick graduation year"
                >
                  {QUICK_YEARS.map((y) => (
                    <button
                      key={y}
                      type="button"
                      className={styles.selectorButton}
                      aria-pressed={year === y}
                      onClick={() => {
                        setYear(y);
                        invalidate();
                      }}
                    >
                      {y}
                    </button>
                  ))}
                </div>
                <div className={styles.inlineInputRow}>
                  <label htmlFor="explorer-grad-year" className={styles.controlLabel}>
                    Other year:
                  </label>
                  <input
                    id="explorer-grad-year"
                    type="number"
                    min={1990}
                    max={2100}
                    inputMode="numeric"
                    placeholder="e.g., 2027"
                    value={year}
                    onChange={(e) => {
                      setYear(e.target.value);
                      invalidate();
                    }}
                    className={styles.compactInput}
                  />
                </div>
              </div>

              <div className={styles.stepBlock}>
                <div className={styles.stepHeading}>
                  <div className={styles.stepTitleRow}>
                    <span className={styles.stepNumber}>03</span>
                    <h3 className={styles.stepTitle}>Academic stage</h3>
                  </div>
                  <Compass size={18} className={styles.noticeIcon} aria-hidden="true" />
                </div>
                <p className={styles.stepHint}>Used to match student-year and fresher tracks.</p>
                <div className={styles.selectorGrid} role="group" aria-label="Academic stage">
                  {ACADEMIC_STAGES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={styles.selectorButton}
                      aria-pressed={stage === s}
                      onClick={() => {
                        setStage(s);
                        invalidate();
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.stepBlock}>
                <div className={styles.stepHeading}>
                  <div className={styles.stepTitleRow}>
                    <span className={styles.stepNumber}>04</span>
                    <h3 className={styles.stepTitle}>Formal experience (optional)</h3>
                  </div>
                  <Briefcase size={18} className={styles.noticeIcon} aria-hidden="true" />
                </div>
                <p className={styles.stepHint}>
                  Leave as &ldquo;Not specified&rdquo; if unsure - we never assume 0 months.
                </p>
                <div
                  className={styles.selectorGrid}
                  role="group"
                  aria-label="Experience preset"
                >
                  {EXPERIENCE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className={styles.selectorButton}
                      aria-pressed={experience === preset.value}
                      onClick={() => {
                        setExperience(preset.value);
                        invalidate();
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className={styles.inlineInputRow}>
                  <label htmlFor="explorer-experience" className={styles.controlLabel}>
                    Exact months:
                  </label>
                  <input
                    id="explorer-experience"
                    type="number"
                    min={0}
                    max={600}
                    inputMode="numeric"
                    placeholder="Optional"
                    value={experience}
                    onChange={(e) => {
                      setExperience(e.target.value);
                      invalidate();
                    }}
                    className={styles.compactInput}
                  />
                </div>
              </div>

              <div className={`${styles.stepBlock} ${styles.stepBlockWide}`}>
                <div className={styles.stepHeading}>
                  <div className={styles.stepTitleRow}>
                    <span className={styles.stepNumber}>05</span>
                    <h3 className={styles.stepTitle}>Skills you already have (optional)</h3>
                  </div>
                  <Code2 size={18} className={styles.noticeIcon} aria-hidden="true" />
                </div>
                <div className={styles.selectorGrid} role="group" aria-label="Quick skill tags">
                  {QUICK_SKILLS.map((skill) => (
                    <button
                      key={skill}
                      type="button"
                      className={styles.selectorButton}
                      aria-pressed={selectedSkills.includes(skill)}
                      onClick={() => toggleSkill(skill)}
                    >
                      {skill}
                    </button>
                  ))}
                </div>
                <div className={styles.inlineInputRow}>
                  <label htmlFor="explorer-custom-skills" className={styles.controlLabel}>
                    Additional skills:
                  </label>
                  <input
                    id="explorer-custom-skills"
                    type="text"
                    value={customSkills}
                    onChange={(e) => {
                      setCustomSkills(e.target.value);
                      invalidate();
                    }}
                    placeholder="e.g., Go, Embedded C, VLSI, Figma (comma separated)"
                    className={`${styles.compactInput} ${styles.compactInputWide}`}
                  />
                </div>
              </div>

              <div className={`${styles.stepBlock} ${styles.stepBlockWide}`}>
                <div className={styles.stepHeading}>
                  <div className={styles.stepTitleRow}>
                    <span className={styles.stepNumber}>06</span>
                    <h3 className={styles.stepTitle}>
                      Self-reported exam qualifications (optional)
                    </h3>
                  </div>
                  <Award size={18} className={styles.noticeIcon} aria-hidden="true" />
                </div>
                <p className={styles.stepHint}>
                  Only select exams you actually hold. TCS iON NQT is an independent assessment
                  scorecard and is kept strictly separate from direct TCS hiring drives.
                </p>
                <div
                  className={styles.selectorGrid}
                  role="group"
                  aria-label="Self-reported exam qualifications"
                >
                  {examOptions.map((exam) => (
                    <button
                      key={exam}
                      type="button"
                      className={styles.selectorButton}
                      aria-pressed={exams.includes(exam)}
                      onClick={() => toggleExam(exam)}
                    >
                      {exam}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {validationMessage && (
              <div className={styles.validationAlert} role="alert">
                <AlertCircle size={18} aria-hidden="true" />
                <span>{validationMessage}</span>
              </div>
            )}

            <div className={styles.questionnaireFooter}>
              <p className={styles.stepHint}>
                <Lock size={14} className="inline mr-1.5 -mt-0.5" aria-hidden="true" />
                Private, temporary preview. Nothing is saved. Confirm all score, age, branch,
                and category rules in the official notice.
              </p>
              <button type="submit" className={styles.primaryCta}>
                Check opportunities
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            </div>
          </form>
        </section>

        {unavailable ? (
          <section className={styles.section} aria-live="polite">
            <ExperienceState
              kind="unavailable"
              variant="section"
              headingLevel="h2"
              title="Catalogue temporarily unavailable"
              description="Live verified opportunities could not be loaded right now. Your answers stay private in this browser tab. Try again shortly or manage your saved Exam Passport."
              onRetry={() => router.refresh()}
              retryLabel="Retry catalogue"
              actionHref="/?tab=passport&section=skills"
              actionLabel="Open Exam Passport"
            />
          </section>
        ) : (
          results && (
            <section
              className={styles.section}
              aria-labelledby="comparison-results-title"
              aria-live="polite"
            >
              <div className={styles.sectionHeader}>
                <div>
                  <span className={styles.sectionKicker}>Requirement Comparison</span>
                  <h2 id="comparison-results-title" className={styles.sectionTitle}>
                    How your profile <em>compares.</em>
                  </h2>
                  <p className={styles.sectionSub}>
                    Evaluated with the canonical EligibleIQ eligibility engine across{' '}
                    {results.length} verified open{' '}
                    {results.length === 1 ? 'opportunity' : 'opportunities'}.
                  </p>
                </div>
              </div>

              <div className={styles.resultsToolbar}>
                <div
                  className={styles.selectorGrid}
                  role="group"
                  aria-label="Filter by requirement status"
                >
                  {(
                    [
                      { id: 'all', label: `All results (${statusCounts.all})` },
                      {
                        id: 'Eligible',
                        label: `Matches recorded requirements (${statusCounts.eligible})`,
                      },
                      {
                        id: 'Potential match / Needs confirmation',
                        label: `Needs confirmation (${statusCounts.confirm})`,
                      },
                      {
                        id: 'Not eligible',
                        label: `Not eligible (${statusCounts.mismatch})`,
                      },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      className={styles.selectorButton}
                      aria-pressed={filter === tab.id}
                      onClick={() => setFilter(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredResults.length === 0 ? (
                <ExperienceState
                  kind={results.length === 0 ? 'empty' : 'no-search-results'}
                  variant="section"
                  headingLevel="h3"
                  title="No verified openings for this result view"
                  description={
                    results.length === 0
                      ? 'There are currently no live verified opportunities in the open catalogue. You can still explore all eleven career hubs or save your qualifications in your Passport.'
                      : 'Switch to another status filter above to inspect the remaining requirement comparisons.'
                  }
                  onRetry={results.length > 0 ? () => setFilter('all') : undefined}
                  retryLabel={results.length > 0 ? `Show all results (${statusCounts.all})` : undefined}
                  actionHref={results.length === 0 ? '/career-pathways' : undefined}
                  actionLabel={results.length === 0 ? 'Explore career pathways' : undefined}
                />
              ) : (
                <div className={styles.comparisonGrid}>
                  {filteredResults.map(({ opportunity, assessment }) => {
                    const isMatch = assessment.status === 'Eligible';
                    const isMismatch = assessment.status === 'Not eligible';
                    const statusLabel = isMatch
                      ? 'Matches recorded requirements'
                      : assessment.status;
                    const primaryReasons = assessment.reasons.slice(0, 4);
                    const extraReasons = assessment.reasons.slice(4);

                    return (
                      <article key={opportunity.id} className={styles.comparisonCard}>
                        <span
                          className={`${styles.statusBadge} ${
                            isMatch
                              ? styles.statusEligible
                              : isMismatch
                                ? styles.statusMismatch
                                : styles.statusConfirm
                          }`}
                        >
                          {isMatch ? (
                            <CheckCircle2 size={15} aria-hidden="true" />
                          ) : isMismatch ? (
                            <XCircle size={15} aria-hidden="true" />
                          ) : (
                            <HelpCircle size={15} aria-hidden="true" />
                          )}
                          {statusLabel}
                        </span>

                        <div>
                          <h3 className={styles.comparisonTitle}>{opportunity.title}</h3>
                          <p className={styles.comparisonOrg}>{opportunity.organization}</p>
                        </div>

                        <p className={styles.comparisonHeadline}>
                          {assessment.headlineReason}
                        </p>

                        <ul className={styles.criteriaList} aria-label="Requirement breakdown">
                          {primaryReasons.map((reason, idx) => {
                            const passed = reason.passed;
                            return (
                              <li key={`${opportunity.id}-r-${idx}`} className={styles.criteriaRow}>
                                <span
                                  className={`${styles.criteriaMarker} ${
                                    passed === 'yes'
                                      ? styles.statusEligible
                                      : passed === 'no'
                                        ? styles.statusMismatch
                                        : styles.statusConfirm
                                  }`}
                                >
                                  {passed === 'yes' ? (
                                    <CheckCircle2 size={13} aria-hidden="true" />
                                  ) : passed === 'no' ? (
                                    <XCircle size={13} aria-hidden="true" />
                                  ) : (
                                    <HelpCircle size={13} aria-hidden="true" />
                                  )}
                                  {passed === 'yes'
                                    ? 'Matches'
                                    : passed === 'no'
                                      ? 'Mismatch'
                                      : 'Confirm'}
                                </span>
                                <div className={styles.criteriaBody}>
                                  <div className={styles.criteriaName}>{reason.criterion}</div>
                                  <p className={styles.criteriaDetail}>{reason.explanation}</p>
                                </div>
                              </li>
                            );
                          })}
                        </ul>

                        {extraReasons.length > 0 && (
                          <details>
                            <summary className={styles.cardLink}>
                              Show {extraReasons.length} additional{' '}
                              {extraReasons.length === 1 ? 'check' : 'checks'}
                            </summary>
                            <ul className={`${styles.criteriaList} mt-3`}>
                              {extraReasons.map((reason, idx) => {
                                const passed = reason.passed;
                                return (
                                  <li
                                    key={`${opportunity.id}-extra-${idx}`}
                                    className={styles.criteriaRow}
                                  >
                                    <span
                                      className={`${styles.criteriaMarker} ${
                                        passed === 'yes'
                                          ? styles.statusEligible
                                          : passed === 'no'
                                            ? styles.statusMismatch
                                            : styles.statusConfirm
                                      }`}
                                    >
                                      {passed === 'yes'
                                        ? 'Matches'
                                        : passed === 'no'
                                          ? 'Mismatch'
                                          : 'Confirm'}
                                    </span>
                                    <div className={styles.criteriaBody}>
                                      <div className={styles.criteriaName}>{reason.criterion}</div>
                                      <p className={styles.criteriaDetail}>{reason.explanation}</p>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </details>
                        )}

                        <Link
                          href={`/opportunities/${encodeURIComponent(
                            opportunity.slug || opportunity.id
                          )}`}
                          className={styles.cardLink}
                        >
                          Official listing details
                          <ArrowUpRight size={16} aria-hidden="true" />
                        </Link>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )
        )}

        {submitted && matchingPrograms.length > 0 && (
          <section className={styles.section} aria-labelledby="recurring-programs-match-title">
            <div className={styles.sectionHeader}>
              <div>
                <span className={styles.sectionKicker}>Hidden &amp; Recurring Pathways</span>
                <h2 id="recurring-programs-match-title" className={styles.sectionTitle}>
                  Recurring programs aligned with <em>your stage &amp; exams.</em>
                </h2>
                <p className={styles.sectionSub}>
                  Established recurring programs, fellowships, and qualification portals matching
                  your academic stage, degree, or exams. Separate from currently open verified job
                  postings; confirm active cycle dates on the official portal.
                </p>
              </div>
              <Link href="/programs" className={styles.cardLink}>
                Browse full program library
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>

            <div className={styles.comparisonGrid}>
              {matchingPrograms.map(({ program, reasons }) => (
                <article key={program.slug} className={styles.comparisonCard}>
                  <span className={`${styles.statusBadge} ${styles.statusConfirm}`}>
                    <Compass size={14} aria-hidden="true" />
                    {getProgramConditionLabel(program)}
                  </span>

                  <div>
                    <h3 className={styles.comparisonTitle}>{program.name}</h3>
                    <p className={styles.comparisonOrg}>
                      {program.organization} · {getProgramOutcomeLabel(program)}
                    </p>
                  </div>

                  <p className={styles.comparisonHeadline}>{program.overview}</p>

                  {reasons.length > 0 && (
                    <ul className={styles.criteriaList} aria-label="Alignment context">
                      {reasons.map((reason, idx) => (
                        <li key={`${program.slug}-reason-${idx}`} className={styles.criteriaRow}>
                          <div className={styles.criteriaBody}>
                            <p className={styles.criteriaDetail}>{reason}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <Link href={`/programs/${program.slug}`} className={styles.cardLink}>
                    Explore program guide
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                </article>
              ))}
            </div>
          </section>
        )}

        <div className={styles.noticeBox} role="note">
          <ShieldAlert size={20} className={styles.noticeIcon} aria-hidden="true" />
          <div>
            <strong>Want to keep your qualifications across sessions?</strong> Save your
            education, skills, and structured NQT/GATE scorecards privately in your{' '}
            <Link href="/?tab=passport&section=skills" className={styles.cardLink}>
              Eligibility &amp; Exam Passport
            </Link>
            .
          </div>
        </div>
      </main>

      <PublicSiteFooter />
    </div>
  );
}
