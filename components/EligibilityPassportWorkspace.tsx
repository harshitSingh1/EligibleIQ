'use client';

import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { syncExamPassportFields } from '@/lib/passport/exam-passport';
import {
  ExamPassportEditor,
  ExamPassportOverview,
} from '@/components/career/ExamPassportCards';
import { OnboardingCompleteArtwork } from '@/components/D04Illustrations';
import styles from '@/components/StudentJourneyD04.module.css';
import walletStyles from '@/components/StudentWorkspaceD04.module.css';
import {
  ShieldCheck,
  GraduationCap,
  Code2,
  Compass,
  SlidersHorizontal,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Edit3,
  Plus,
  X,
  Clock,
  Lock,
  ChevronDown,
  Laptop,
  Building2,
  Globe2,
  Check,
  Award,
  RotateCcw,
  Target,
  Zap,
} from 'lucide-react';
import {
  EMPTY_STUDENT_PROFILE,
  StudentProfile,
  ExamQualificationRecord,
  OpportunityRecord,
  ACADEMIC_STAGES,
  DEGREE_OPTIONS,
  OPPORTUNITY_CATEGORIES,
  WorkMode,
  AcademicStage,
} from '@/lib/opportunities-data';
import {
  OnboardingStepId,
  PassportSectionId,
  ONBOARDING_STEPS_META,
  EDUCATION_STATUS_OPTIONS,
  HIGHEST_QUALIFICATION_OPTIONS,
  ACADEMIC_SCORE_TYPES,
  PROGRAMMING_LANGUAGE_OPTIONS,
  TOOLS_AND_TECH_OPTIONS,
  NON_TECHNICAL_SKILLS_OPTIONS,
  AREAS_OF_INTEREST_OPTIONS,
  OPPORTUNITY_TYPES_OF_INTEREST_OPTIONS,
  PREFERRED_INDUSTRIES_OPTIONS,
  PREFERRED_ROLES_OPTIONS,
  INDIAN_LOCATION_OPTIONS,
  DEADLINE_REMINDER_OPTIONS,
  normalizeStudentPassport,
  validatePassportSection,
  calculatePassportCompleteness,
  summarizePassportCatalogImpact,
  deriveAcademicStageFromEducation,
} from '@/lib/passport/passport-engine';

export interface EligibilityPassportWorkspaceProps {
  profile: StudentProfile;
  opportunities: OpportunityRecord[];
  isAuthenticated: boolean;
  isSavingProfile?: boolean;
  initialMode?: 'overview' | 'onboarding';
  initialFocusedSection?: PassportSectionId | null;
  onSaveProfile: (updated: StudentProfile) => Promise<void> | void;
  onExploreOpportunities: () => void;
  onOpenSignIn?: () => void;
}

const EDUCATION_STATUS_DESCRIPTORS: Record<string, string> = {
  'School / Pre-university': 'Class 10–12 or pre-college',
  Undergraduate: 'Pursuing bachelor’s / diploma',
  Postgraduate: 'Master’s, M.Tech, MCA, or PhD',
  'Graduated / Alumni': 'Completed degree / fresher',
};

const DEGREE_DESCRIPTORS: Record<string, string> = {
  'B.Tech / B.E.': 'Engineering & technology',
  'B.Sc': 'Undergraduate science',
  'BCA': 'Computer applications',
  'M.Tech / M.E.': 'Postgraduate engineering',
  'MCA': 'Postgraduate computer applications',
  'M.Sc': 'Postgraduate science',
  'Integrated Dual Degree': 'Combined degree programme',
  'B.Com': 'Commerce',
  'BBA': 'Business administration',
  'MBA': 'Postgraduate business',
  'PGDM': 'Postgraduate management diploma',
  'B.A. / Humanities': 'Arts, policy & humanities',
  'PhD / Doctoral': 'Doctoral & advanced research',
};

const POPULAR_SKILLS = [
  'TypeScript',
  'Python',
  'React',
  'Data Structures',
  'SQL',
  'Git',
  'System Design',
  'Machine Learning',
  'C++',
  'Java',
  'Go',
  'Node.js',
  'Product Thinking',
  'Geospatial Analysis',
];

const POPULAR_SKILLS_TO_LEARN = [
  'System Design',
  'Distributed Systems',
  'Kubernetes',
  'Rust',
  'LLM Engineering',
  'Cloud Architecture',
  'Quantitative Finance',
  'Cybersecurity',
];

const OPPORTUNITY_TRACK_DESCRIPTORS: Record<string, string> = {
  Internships: 'Summer, winter & year-round terms',
  'Full-time jobs': 'Entry-level & campus roles',
  'Graduate / fresher opportunities': 'GET & early-career programs',
  Scholarships: 'Merit, need & state grants',
  Fellowships: 'Funded cohorts & leadership',
  Hackathons: 'Sprint builds & prize challenges',
  Competitions: 'Case, coding & innovation tracks',
  'Research opportunities': 'Lab internships & SRF projects',
  'Training programs': 'Apprenticeships & bootcamps',
  'Entrepreneurship programs': 'Incubators & student ventures',
  'Government / public-sector opportunities': 'ISRO, DRDO, PSU & civic tracks',
};

const CAREER_GOAL_PRESETS = [
  {
    id: 'software-internship',
    title: 'Software & Product Internship',
    statement: 'Land a product engineering or full-stack internship at a high-craft team',
  },
  {
    id: 'ai-research',
    title: 'AI & Research Fellowship',
    statement: 'Join a funded machine learning, space, or systems research fellowship',
  },
  {
    id: 'scholarship-funding',
    title: 'Merit or Need Scholarship',
    statement: 'Secure verified national or institutional funding to support my degree',
  },
  {
    id: 'open-source-hackathons',
    title: 'Open Source & Hackathons',
    statement: 'Contribute to global open-source cohorts like GSoC and national hackathons',
  },
  {
    id: 'graduate-fresher',
    title: 'Graduate Trainee & Apprenticeship',
    statement: 'Transition into a structured graduate engineer trainee or NATS apprenticeship role',
  },
  {
    id: 'public-sector',
    title: 'Public Sector & Exam Tracks',
    statement: 'Qualify for national scientific, civic, or exam-linked public-sector openings',
  },
];

const WORK_MODE_CARDS: { mode: WorkMode; caption: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { mode: 'Remote', caption: 'Work or learn from anywhere', icon: Globe2 },
  { mode: 'Hybrid', caption: 'Mix of remote & in-person studio', icon: Laptop },
  { mode: 'On-site', caption: 'In-person lab, office or campus', icon: Building2 },
];

function toggleItem<T>(list: T[] = [], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function getPassportMilestone(percent: number): { title: string; subtitle: string } {
  if (percent <= 0) return { title: 'Blank slate', subtitle: 'Add your degree to unlock tailored checks' };
  if (percent < 40) return { title: 'Getting started', subtitle: 'A few taps reveal more matches' };
  if (percent < 75) return { title: 'Building momentum', subtitle: 'Your profile is taking shape' };
  if (percent < 100) return { title: 'Almost complete', subtitle: 'Just a couple of details left' };
  return { title: 'Passport complete', subtitle: 'All core matching attributes filled' };
}

function QuickPassport({ draft, update, save, busy, percent, likelyCount, totalCount, advanced, explore, skipToOverview, error }: {
  draft: StudentProfile;
  update: (patch: Partial<StudentProfile>) => void;
  save: () => void;
  busy: boolean;
  percent: number;
  likelyCount: number;
  totalCount: number;
  advanced: () => void;
  explore: () => void;
  skipToOverview: () => void;
  error?: string;
}) {
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const reduced = useReducedMotion();
  const titles = ['Where are you now?', 'What are you studying?', 'What draws you in?', 'What can you do?'];
  const labels = ['Stage', 'Education', 'Interests', 'Skills'];
  const milestone = getPassportMilestone(percent);
  const school = draft.educationStatus === 'School / Pre-university';
  const graduate = draft.educationStatus === 'Graduated / Alumni';
  const stages = ACADEMIC_STAGES.filter(s => graduate === (s === 'Recent Graduate' || s === 'Early Career (0-3 Yrs)'));
  const valid = [
    Boolean(draft.educationStatus && (school || stages.includes(draft.academicStage))),
    validatePassportSection('education', draft).valid,
    true,
    Number.isInteger(draft.experienceMonths) && draft.experienceMonths >= 0 && draft.experienceMonths <= 120,
  ][step];
  const field = 'block w-full min-w-0 mt-2 p-3 rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] text-base font-normal text-[var(--eiq-ink)] focus:border-[var(--eiq-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--eiq-primary)]/25';
  const chip = 'rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] text-[var(--eiq-ink)] px-4 py-3 text-sm font-semibold cursor-pointer motion-safe:transition-all motion-safe:hover:-translate-y-0.5 hover:border-[var(--eiq-primary)] aria-pressed:bg-[var(--eiq-action)] aria-pressed:border-[var(--eiq-action)] aria-pressed:text-white aria-pressed:shadow-md';
  const choice = (label: string, key: 'areasOfInterest' | 'preferredIndustries' | 'preferredRoles' | 'preferredLocations' | 'preferredWorkModes', options: readonly string[]) => {
    const values = draft[key] ?? [];
    return <label className="block text-sm font-semibold mt-4">{label}
      <select className={field} value={values[0] ?? ''} onChange={e => {
        const selected = e.target.value;
        update({ [key]: Array.from(new Set([selected, ...values.slice(1)].filter(Boolean))) });
      }}>
        <option value="">Choose later</option>
        {Array.from(new Set([...values, ...options])).map(v => <option key={v}>{v}</option>)}
      </select>
    </label>;
  };
  const go = (next: number) => {
    setDirection(next >= step ? 1 : -1);
    setStep(next);
    // Focus the incoming question after the previous card has exited.
  };
  return (
    <div
      data-testid="onboarding-intro-screen"
      className="mx-auto max-w-2xl overflow-hidden rounded-[28px] border border-[var(--eiq-border)] bg-[var(--eiq-surface)] text-[var(--eiq-ink)] shadow-[var(--eiq-shadow)]"
    >
      <div className="relative overflow-hidden bg-[radial-gradient(circle_at_84%_16%,rgba(167,139,250,0.42),transparent_44%),linear-gradient(125deg,#1d1942,#4f2dc2)] text-white p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-violet-200">Quick Passport Setup</p>
            <p className="mt-2 flex items-baseline gap-2.5" aria-live="polite">
              <strong className="text-4xl sm:text-5xl font-display font-bold tracking-tight tabular-nums">{percent}%</strong>
              <span className="text-sm font-medium text-violet-100">{milestone.title}</span>
            </p>
            {totalCount > 0 && (
              <p className="mt-1.5 text-xs text-violet-200 tabular-nums">
                {likelyCount > 0
                  ? `${likelyCount} of ${totalCount} verified listings already match your criteria`
                  : `${totalCount} verified listings ready to check as you fill this in`}
              </p>
            )}
          </div>
          <motion.div
            aria-hidden="true"
            className="hidden sm:flex w-16 h-16 rounded-2xl bg-white/12 border border-white/20 items-center justify-center shrink-0"
            animate={reduced ? undefined : { y: [0, -5, 0], rotate: [0, 3, 0] }}
            transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
          >
            <ShieldCheck className="w-8 h-8 text-amber-300" />
          </motion.div>
        </div>

        <div role="progressbar" aria-label="Passport completeness" aria-valuenow={percent} className="mt-5 h-2.5 rounded-full bg-white/15 overflow-hidden">
          <motion.div
            className="h-full rounded-full bg-amber-300"
            initial={false}
            animate={{ width: `${percent}%` }}
            transition={{ duration: reduced ? 0 : 0.4, ease: [0.16, 1, 0.3, 1] }}
          />
        </div>

        <ol className="mt-4 grid grid-cols-4 gap-2 text-xs">
          {labels.map((label, i) => {
            const done = i < step;
            const active = i === step;
            return (
              <li key={label} aria-current={active ? 'step' : undefined}>
                <button
                  type="button"
                  disabled={busy || i > step + 1 || (i > step && !valid)}
                  onClick={() => go(i)}
                  className={`w-full flex flex-col sm:flex-row items-center gap-1.5 py-1 disabled:cursor-default text-left transition-colors cursor-pointer ${
                    active ? 'font-bold text-amber-200' : done ? 'text-white' : 'text-white/65'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-full grid place-items-center text-[11px] font-mono shrink-0 ${
                    done ? 'bg-amber-300 text-[#1d1942]' : active ? 'bg-white text-[#1d1942]' : 'bg-white/15 text-white'
                  }`}>
                    {done ? <Check className="w-3 h-3" /> : i + 1}
                  </span>
                  <span className="truncate">{label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="p-5 sm:p-8">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            onAnimationComplete={() => {
              if (document.activeElement?.closest('[data-testid="onboarding-intro-screen"] button')) {
                document.getElementById('passport-question')?.focus();
              }
            }}
            initial={reduced ? false : { opacity: 0, x: direction * 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduced ? undefined : { opacity: 0, x: direction * -18 }}
            transition={{ duration: reduced ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <h1 id="passport-question" tabIndex={-1} className="scroll-mt-32 outline-none text-2xl sm:text-3xl font-display font-bold tracking-tight text-balance mb-5">
              {step === 1 && graduate ? 'What did you study?' : titles[step]}
            </h1>

            {step === 0 && (
              <>
                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                  {EDUCATION_STATUS_OPTIONS.map((status) => {
                    const selected = draft.educationStatus === status;
                    return (
                      <motion.button
                        key={status}
                        type="button"
                        whileTap={reduced ? undefined : { scale: 0.98 }}
                        className={`${chip} min-w-0 text-sm text-left flex items-start justify-between gap-2`}
                        aria-pressed={selected}
                        onClick={() => update({
                          educationStatus: status,
                          academicStage: status === draft.educationStatus ? draft.academicStage : EMPTY_STUDENT_PROFILE.academicStage,
                          currentSemester: '',
                        })}
                      >
                        <div>
                          <span className="block">{status}</span>
                          <span className={`hidden sm:block text-xs font-normal mt-1 ${selected ? 'text-white/85' : 'text-[var(--eiq-muted)]'}`}>
                            {EDUCATION_STATUS_DESCRIPTORS[status]}
                          </span>
                        </div>
                        {selected && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-amber-200" />}
                      </motion.button>
                    );
                  })}
                </div>
                {draft.educationStatus && !school && (
                  <label className="block text-sm font-semibold mt-5">
                    Academic stage
                    <select className={field} value={draft.academicStage} onChange={e => update({ academicStage: e.target.value as AcademicStage, currentSemester: e.target.value })}>
                      <option value="">Choose stage</option>
                      {stages.map(s => <option key={s}>{s}</option>)}
                    </select>
                  </label>
                )}
              </>
            )}

            {step === 1 && (
              <div className="grid sm:grid-cols-2 gap-4 text-sm font-semibold">
                <label>
                  {school ? 'Target program' : 'Degree'}
                  <select className={field} value={draft.degree} onChange={e => update({ degree: e.target.value, courseName: e.target.value })}>
                    <option value="">Choose a degree</option>
                    {DEGREE_OPTIONS.map(d => <option key={d}>{d}</option>)}
                  </select>
                </label>
                <label>
                  Graduation year
                  <select className={field} value={draft.graduationYear || ''} onChange={e => update({ graduationYear: Number(e.target.value) })}>
                    <option value="">Choose year</option>
                    {Array.from({ length: 19 }, (_, i) => <option key={i}>{2033 - i}</option>)}
                  </select>
                </label>
                {!school && (
                  <label>
                    Branch or specialization
                    <input className={field} value={draft.branch} maxLength={80} placeholder="e.g. Computer Science" onChange={e => update({ branch: e.target.value })} />
                  </label>
                )}
                <label>
                  Institution (optional)
                  <input className={field} value={draft.institution} maxLength={140} placeholder="Your college or school" onChange={e => update({ institution: e.target.value })} />
                </label>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-3">
                <p className="text-sm text-[var(--eiq-muted)]">Pick everything you want to hear about. You can change these anytime.</p>
                <div className="flex flex-wrap gap-2">
                  {OPPORTUNITY_CATEGORIES.map((c) => (
                    <motion.button
                      key={c}
                      type="button"
                      whileTap={reduced ? undefined : { scale: 0.96 }}
                      className={chip}
                      aria-pressed={draft.interests.includes(c)}
                      onClick={() => update({ interests: toggleItem(draft.interests, c) })}
                    >
                      {draft.interests.includes(c) ? `✓ ${c}` : c}
                    </motion.button>
                  ))}
                </div>
                {choice('Main interest', 'areasOfInterest', AREAS_OF_INTEREST_OPTIONS)}
                {choice('Preferred industry', 'preferredIndustries', PREFERRED_INDUSTRIES_OPTIONS)}
                {choice('Target role', 'preferredRoles', PREFERRED_ROLES_OPTIONS)}
              </div>
            )}

            {step === 3 && (
              <>
                <p className="text-sm text-[var(--eiq-muted)] mb-3">Tap the skills you already feel comfortable with.</p>
                <div className="flex flex-wrap gap-2">
                  {Array.from(new Set([...draft.skills, ...PROGRAMMING_LANGUAGE_OPTIONS.slice(0, 6), ...TOOLS_AND_TECH_OPTIONS.slice(0, 4), ...NON_TECHNICAL_SKILLS_OPTIONS.slice(0, 5)])).map((s) => (
                    <motion.button
                      key={s}
                      type="button"
                      whileTap={reduced ? undefined : { scale: 0.96 }}
                      className={chip}
                      aria-pressed={draft.skills.includes(s)}
                      onClick={() => update({ skills: toggleItem(draft.skills, s) })}
                    >
                      {draft.skills.includes(s) ? `✓ ${s}` : s}
                    </motion.button>
                  ))}
                </div>
                <label className="block mt-5 text-sm font-semibold">
                  Prior formal experience (months)
                  <input className={field} type="number" min={0} max={120} value={draft.experienceMonths} onChange={e => update({ experienceMonths: Number(e.target.value) })} />
                </label>
                <div className="grid gap-x-3 sm:grid-cols-2">
                  {choice('Work mode', 'preferredWorkModes', ['Remote', 'Hybrid', 'On-site'])}
                  {choice('Preferred location', 'preferredLocations', INDIAN_LOCATION_OPTIONS)}
                </div>
                <label className="block text-sm font-semibold mt-4">Deadline reminders
                  <select className={field} value={draft.digestFrequency} onChange={e => update({ digestFrequency: e.target.value as StudentProfile['digestFrequency'] })}>
                    {['Paused', 'Daily', 'Weekly', 'Closing Soon Only'].map(v => <option key={v}>{v}</option>)}
                  </select>
                </label>
              </>
            )}
          </motion.div>
        </AnimatePresence>

        {error && <p role="alert" className="mt-3 text-sm font-medium text-[var(--color-error)]">{error}</p>}

        <div className="flex items-center justify-between gap-2 mt-7 pt-5 border-t border-[var(--eiq-border)]">
          <button
            type="button"
            className="text-sm font-semibold text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] cursor-pointer hover:underline whitespace-nowrap shrink-0"
            data-testid={step === 0 ? 'explore-opportunities-first-btn' : undefined}
            onClick={() => step ? go(step - 1) : explore()}
          >
            {step ? 'Back' : 'Explore first'}
          </button>
          <motion.button
            type="button"
            whileTap={reduced ? undefined : { scale: 0.98 }}
            data-testid={step === 0 ? 'start-passport-onboarding-btn' : undefined}
            disabled={!valid || busy}
            className="rounded-xl px-3 sm:px-6 py-3 text-sm sm:text-base text-white bg-[var(--eiq-action)] font-semibold shadow-[var(--eiq-shadow-glow)] hover:bg-[var(--eiq-action-hover)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 inline-flex items-center gap-2"
            onClick={() => step === 3 ? save() : go(step + 1)}
          >
            <span>{busy ? 'Saving…' : step === 3 ? 'Save Passport' : step === 2 && !draft.interests.length && !draft.preferredRoles?.length && !draft.preferredIndustries?.length && !draft.areasOfInterest?.length ? 'Skip for now' : 'Continue'}</span>
            {!busy && (step === 3 ? <CheckCircle2 className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />)}
          </motion.button>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-5 text-xs text-[var(--eiq-muted)]">
          <button type="button" className="underline underline-offset-4 cursor-pointer hover:text-[var(--eiq-ink)]" onClick={advanced}>
            Open detailed setup
          </button>
          <button type="button" className="underline underline-offset-4 cursor-pointer hover:text-[var(--eiq-ink)]" onClick={skipToOverview}>
            Go to Passport overview
          </button>
        </div>
      </div>
    </div>
  );
}

export function EligibilityPassportWorkspace(props: EligibilityPassportWorkspaceProps) {
  // A different account always starts with its own draft and setup step.
  return <PassportSession key={props.profile.uid} {...props} />;
}

function PassportSession({
  profile,
  opportunities,
  isAuthenticated,
  isSavingProfile = false,
  initialMode,
  initialFocusedSection = null,
  onSaveProfile,
  onExploreOpportunities,
  onOpenSignIn,
}: EligibilityPassportWorkspaceProps) {
  const prefersReducedMotion = useReducedMotion();
  const normalizedProfile = useMemo(() => normalizeStudentPassport(profile), [profile]);

  const [mode, setMode] = useState<'overview' | 'onboarding'>(() => {
    if (initialMode) return initialMode;
    return !initialFocusedSection && (!normalizedProfile.onboardingCompleted || !normalizedProfile.degree || !normalizedProfile.graduationYear) ? 'onboarding' : 'overview';
  });

  const [onboardingStage, setOnboardingStage] = useState<'intro' | OnboardingStepId | 'complete'>('intro');
  const [draft, setDraft] = useState<StudentProfile>(() => normalizeStudentPassport(profile));
  const [activeTab, setActiveTab] = useState<PassportSectionId>(initialFocusedSection || 'education');
  const [editingSection, setEditingSection] = useState<PassportSectionId | null>(initialFocusedSection);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(
    null
  );
  const [pendingCancelConfirm, setPendingCancelConfirm] = useState<PassportSectionId | 'switch' | null>(null);
  const [nextTargetSection, setNextTargetSection] = useState<PassportSectionId | null>(null);

  const [customSkillInput, setCustomSkillInput] = useState('');
  const [customSkillToLearnInput, setCustomSkillToLearnInput] = useState('');

  const completeness = useMemo(() => calculatePassportCompleteness(draft), [draft]);
  const catalogImpact = useMemo(
    () => summarizePassportCatalogImpact(opportunities, draft),
    [draft, opportunities]
  );

  const normalizedJson = useMemo(() => JSON.stringify(normalizedProfile), [normalizedProfile]);
  const isDraftDirty = useMemo(() => {
    return normalizedJson !== JSON.stringify(normalizeStudentPassport(draft));
  }, [normalizedJson, draft]);

  // Accept same-account refreshes only while the draft still matches its source.
  const [draftSource, setDraftSource] = useState(normalizedJson);
  if (draftSource !== normalizedJson) {
    setDraftSource(normalizedJson);
    if (!editingSection && JSON.stringify(draft) === draftSource) {
      setDraft(normalizedProfile);
      if (!initialMode && !initialFocusedSection && onboardingStage === 'intro') {
        setMode(normalizedProfile.onboardingCompleted && normalizedProfile.degree && normalizedProfile.graduationYear
          ? 'overview' : 'onboarding');
      }
    }
  }

  const handleFieldChange = <K extends keyof StudentProfile>(key: K, value: StudentProfile[K]) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'educationStatus') {
        next.academicStage = deriveAcademicStageFromEducation(
          next.educationStatus || 'Undergraduate',
          next.academicStage
        );
      }
      return next;
    });
    if (validationErrors[key as string]) {
      setValidationErrors((prev) => {
        const copy = { ...prev };
        delete copy[key as string];
        return copy;
      });
    }
  };

  const handleExamQualificationsChange = (next: { qualifiedExams: string[]; examQualifications: ExamQualificationRecord[] }) => {
    setDraft((prev) => ({
      ...prev,
      examQualifications: next.examQualifications,
      qualifiedExams: next.qualifiedExams,
    }));
    setValidationErrors((prev) => {
      const hasExamErr = Object.keys(prev).some(
        (k) => k === 'examQualifications' || k.startsWith('exam_')
      );
      if (!hasExamErr) return prev;
      const copy: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (k !== 'examQualifications' && !k.startsWith('exam_')) {
          copy[k] = v;
        }
      }
      return copy;
    });
  };

  const addCustomTag = (
    field: 'skills' | 'skillsToLearn' | 'certifications',
    rawValue: string,
    clearInput: () => void
  ) => {
    const trimmed = rawValue.trim();
    if (!trimmed) return;
    const existing = draft[field] || [];
    if (!existing.includes(trimmed)) {
      handleFieldChange(field, [...existing, trimmed]);
    }
    clearInput();
  };

  const handleStepNext = (currentStep: OnboardingStepId) => {
    if (
      currentStep === 'education' ||
      currentStep === 'skills' ||
      currentStep === 'goals' ||
      currentStep === 'preferences'
    ) {
      const validation = validatePassportSection(currentStep, draft);
      if (!validation.valid) {
        setValidationErrors(validation.errors);
        setStatusBanner({
          type: 'error',
          message: 'Please resolve the highlighted fields before continuing.',
        });
        return;
      }
    }
    setValidationErrors({});
    setStatusBanner(null);

    const order: OnboardingStepId[] = ['education', 'skills', 'goals', 'preferences', 'review'];
    const idx = order.indexOf(currentStep);
    if (idx >= 0 && idx < order.length - 1) {
      setOnboardingStage(order[idx + 1]);
    }
  };

  const handleStepBack = (currentStep: OnboardingStepId) => {
    setValidationErrors({});
    setStatusBanner(null);
    const order: OnboardingStepId[] = ['education', 'skills', 'goals', 'preferences', 'review'];
    const idx = order.indexOf(currentStep);
    if (idx === 0) {
      setOnboardingStage('intro');
    } else if (idx > 0) {
      setOnboardingStage(order[idx - 1]);
    }
  };

  const handleFinishOnboarding = async () => {
    if (isSavingProfile) return;
    const eduVal = validatePassportSection('education', draft);
    const skillsVal = validatePassportSection('skills', draft);
    if (!eduVal.valid || !skillsVal.valid) {
      setValidationErrors({ ...eduVal.errors, ...skillsVal.errors });
      setStatusBanner({
        type: 'error',
        message: 'Please fix the validation errors in your Education or Skills links before saving.',
      });
      return;
    }

    const syncedExams = syncExamPassportFields({
      qualifiedExams: draft.qualifiedExams,
      examQualifications: draft.examQualifications,
    });
    const updatedProfile: StudentProfile = {
      ...draft,
      qualifiedExams: syncedExams.qualifiedExams,
      examQualifications: syncedExams.examQualifications,
      onboardingCompleted: true,
      lastUpdatedAt: new Date().toISOString(),
    };
    try {
      await onSaveProfile(updatedProfile);
      setDraft(updatedProfile);
      setOnboardingStage('complete');
      setStatusBanner(null);
    } catch {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setStatusBanner({
        type: 'error',
        message: offline
          ? 'You appear to be offline. Your Passport edits remain open so you can save once connected.'
          : 'Could not save your Eligibility Passport right now. Your unsaved edits remain open to try again.',
      });
    }
  };

  const handleSaveSection = async (section: PassportSectionId) => {
    if (isSavingProfile) return;
    const validation = validatePassportSection(section, draft);
    if (!validation.valid) {
      setValidationErrors(validation.errors);
      setStatusBanner({
        type: 'error',
        message: 'Please check the highlighted fields in this section.',
      });
      return;
    }

    const syncedExams = syncExamPassportFields({
      qualifiedExams: draft.qualifiedExams,
      examQualifications: draft.examQualifications,
    });
    const updatedProfile: StudentProfile = {
      ...draft,
      qualifiedExams: syncedExams.qualifiedExams,
      examQualifications: syncedExams.examQualifications,
      onboardingCompleted: true,
      lastUpdatedAt: new Date().toISOString(),
    };
    setValidationErrors({});
    try {
      await onSaveProfile(updatedProfile);
      setEditingSection(null);
      setPendingCancelConfirm(null);
      setStatusBanner({
        type: 'success',
        message: `${
          ONBOARDING_STEPS_META.find((s) => s.id === section)?.shortLabel || 'Section'
        } saved. Eligibility checks updated across ${opportunities.length} opportunities.`,
      });
    } catch {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setStatusBanner({
        type: 'error',
        message: offline
          ? 'You appear to be offline. Your section edits remain open until connection returns.'
          : 'Could not save this section right now. Your edits remain open in the form so nothing is lost.',
      });
    }
  };

  const requestStartEditSection = (target: PassportSectionId) => {
    if (editingSection && editingSection !== target && isDraftDirty) {
      setNextTargetSection(target);
      setPendingCancelConfirm('switch');
      return;
    }
    setActiveTab(target);
    setValidationErrors({});
    setStatusBanner(null);
    setPendingCancelConfirm(null);
    setEditingSection(target);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const el = document.querySelector(`[data-testid="passport-section-${target}"]`);
        if (el && typeof el.scrollIntoView === 'function') {
          const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        }
      });
    }
  };

  const requestSelectTab = (target: PassportSectionId) => {
    if (editingSection && editingSection !== target && isDraftDirty) {
      setNextTargetSection(target);
      setPendingCancelConfirm('switch');
      return;
    }
    if (editingSection && editingSection !== target) {
      setEditingSection(null);
    }
    setActiveTab(target);
    setValidationErrors({});
    setPendingCancelConfirm(null);
  };

  const requestCancelSection = (section: PassportSectionId) => {
    if (isDraftDirty) {
      setPendingCancelConfirm(section);
      return;
    }
    setDraft(normalizedProfile);
    setValidationErrors({});
    setEditingSection(null);
  };

  const confirmDiscardChanges = () => {
    setDraft(normalizedProfile);
    setValidationErrors({});
    if (pendingCancelConfirm === 'switch' && nextTargetSection) {
      setActiveTab(nextTargetSection);
      setEditingSection(nextTargetSection);
    } else {
      setEditingSection(null);
    }
    setPendingCancelConfirm(null);
    setNextTargetSection(null);
  };

  const handleResetPassport = async () => {
    if (isSavingProfile) return;
    const cleared: StudentProfile = normalizeStudentPassport({
      ...EMPTY_STUDENT_PROFILE,
      uid: normalizedProfile.uid,
      displayName: normalizedProfile.displayName,
      email: normalizedProfile.email,
      onboardingCompleted: false,
      lastUpdatedAt: new Date().toISOString(),
    });
    try {
      await onSaveProfile(cleared);
      setDraft(cleared);
      setEditingSection(null);
      setShowResetConfirm(false);
      setValidationErrors({});
      setStatusBanner(null);
      setOnboardingStage('intro');
      setMode('onboarding');
    } catch {
      setStatusBanner({
        type: 'error',
        message: 'Could not clear your Passport right now. Please try again.',
      });
      setShowResetConfirm(false);
    }
  };

  // ============================================================================
  // SHARED SECTION FORM RENDERERS (Visual Selectable Cards + Progressive Disclosure)
  // ============================================================================

  const renderEducationForm = () => {
    const isSchool = draft.educationStatus === 'School / Pre-university';
    const isGraduated = draft.educationStatus === 'Graduated / Alumni';
    const hasAdvancedEduError = Boolean(validationErrors.academicScore);

    return (
      <div className="space-y-6" data-testid="passport-form-education">
        {/* 1. Education Status Cards */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)]">
              Current Stage <span className="text-[var(--eiq-primary)]">*</span>
            </label>
            <span className="text-xs text-[var(--eiq-muted)]">Select one</span>
          </div>
          <div className={styles.choiceGrid} role="group" aria-label="Current Education Status">
            {EDUCATION_STATUS_OPTIONS.map((opt) => {
              const active = draft.educationStatus === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    handleFieldChange('educationStatus', opt as StudentProfile['educationStatus'])
                  }
                  className={styles.choiceCard}
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className={styles.choiceCardTitle}>{opt}</span>
                    {active && (
                      <span className="w-5 h-5 rounded-full bg-[var(--eiq-action)] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <span className={styles.choiceCardMeta}>
                    {EDUCATION_STATUS_DESCRIPTORS[opt] || 'Academic track'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Degree / Qualification Cards */}
        <div className="space-y-2.5 pt-2 border-t border-[var(--eiq-border)]">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)]">
              {isSchool ? 'Target Program' : 'Degree Track'}{' '}
              <span className="text-[var(--eiq-primary)]">*</span>
            </label>
            <span className="text-xs font-medium text-[var(--eiq-primary)]">{draft.degree || 'Choose degree'}</span>
          </div>
          {draft.degree && !DEGREE_OPTIONS.includes(draft.degree) && (
            <p className="text-xs text-[var(--eiq-muted)]">
              Saved qualification: {draft.degree}. Select your exact degree for more accurate eligibility checks.
            </p>
          )}
          <div className={styles.choiceGrid} role="group" aria-label="Degree Category">
            {DEGREE_OPTIONS.map((deg) => {
              const active = draft.degree === deg;
              return (
                <button
                  key={deg}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleFieldChange('degree', deg)}
                  className={styles.choiceCard}
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className={styles.choiceCardTitle}>{deg}</span>
                    {active && (
                      <span className="w-5 h-5 rounded-full bg-[var(--eiq-action)] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <span className={styles.choiceCardMeta}>
                    {DEGREE_DESCRIPTORS[deg] || 'Academic degree'}
                  </span>
                </button>
              );
            })}
          </div>
          {validationErrors.degree && (
            <p className="text-xs font-medium text-[var(--color-error)] mt-1">{validationErrors.degree}</p>
          )}
        </div>

        {/* 3. Core Specialization, Year & Graduation Batch */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[var(--eiq-border)]">
          {!isSchool && (
            <div className="md:col-span-1">
              <label
                htmlFor="passport-branch-input"
                className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-1.5"
              >
                Specialization / Branch <span className="text-[var(--eiq-primary)]">*</span>
              </label>
              <input
                id="passport-branch-input"
                type="text"
                value={draft.branch}
                onChange={(e) => handleFieldChange('branch', e.target.value)}
                placeholder="e.g., Computer Science, ECE"
                aria-label="Stream or Specialization"
                className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
              />
              {validationErrors.branch && (
                <p className="text-xs font-medium text-[var(--color-error)] mt-1">{validationErrors.branch}</p>
              )}
            </div>
          )}

          {!isGraduated && (
            <div>
              <label
                htmlFor="passport-stage-select"
                className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-1.5"
              >
                Academic Year <span className="text-[var(--eiq-primary)]">*</span>
              </label>
              <select
                id="passport-stage-select"
                value={draft.academicStage}
                onChange={(e) => {
                  const stage = e.target.value as AcademicStage;
                  setDraft((prev) => ({
                    ...prev,
                    academicStage: stage,
                    currentSemester: stage,
                  }));
                }}
                aria-label="Current Academic Stage"
                className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
              >
                <option value="">Choose a stage</option>
                {ACADEMIC_STAGES.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="passport-grad-year-input"
              className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-1.5"
            >
              {isGraduated ? 'Graduation Year' : 'Expected Graduation'}{' '}
              <span className="text-[var(--eiq-primary)]">*</span>
            </label>
            <input
              id="passport-grad-year-input"
              type="number"
              min={2015}
              max={2033}
              value={draft.graduationYear || ''}
              onChange={(e) => handleFieldChange('graduationYear', Number(e.target.value))}
              aria-label="Graduation Year"
              className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm font-mono text-[var(--eiq-ink)] focus:outline-none"
            />
            {validationErrors.graduationYear && (
              <p className="text-xs font-medium text-[var(--color-error)] mt-1">{validationErrors.graduationYear}</p>
            )}
          </div>
        </div>

        {/* 4. Progressive Disclosure for Advanced / Optional Education Fields */}
        <details
          className={`group ${styles.disclosurePanel}`}
          open={hasAdvancedEduError || mode === 'overview' ? true : undefined}
        >
          <summary className={styles.disclosureSummary}>
            <span className="flex items-center gap-2">
              <span>Advanced &amp; optional education details</span>
              <span className="text-xs font-normal text-[var(--eiq-muted)]">
                (Institution, CGPA / %, course title)
              </span>
            </span>
            <ChevronDown className="w-4 h-4 text-[var(--eiq-muted)] transition-transform group-open:rotate-180 shrink-0" />
          </summary>

          <div className={`${styles.disclosureBody} space-y-4`}>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  Institution / University
                </label>
                <input
                  type="text"
                  value={draft.institution}
                  onChange={(e) => handleFieldChange('institution', e.target.value)}
                  placeholder="e.g., NIT Trichy or Delhi University"
                  aria-label="Institution Name"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  Highest Completed Qualification
                </label>
                <select
                  value={draft.highestQualification || ''}
                  onChange={(e) => handleFieldChange('highestQualification', e.target.value)}
                  aria-label="Highest Completed Qualification"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
                >
                  <option value="">Choose qualification</option>
                  {HIGHEST_QUALIFICATION_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  {isSchool ? 'Board / Track Name' : 'Exact Course Title'}
                </label>
                <input
                  type="text"
                  value={draft.courseName || ''}
                  onChange={(e) => handleFieldChange('courseName', e.target.value)}
                  placeholder={isSchool ? 'e.g., CBSE Class 12 PCM' : 'e.g., B.Tech (Honours) in CSE'}
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[var(--eiq-border)]">
              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  Academic Score (Optional)
                </label>
                <input
                  type="text"
                  value={draft.academicScore || ''}
                  onChange={(e) => handleFieldChange('academicScore', e.target.value)}
                  placeholder="e.g., 8.4 or 82%"
                  aria-label="Academic Score"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm font-mono text-[var(--eiq-ink)] focus:outline-none"
                />
                {validationErrors.academicScore && (
                  <p className="text-xs font-medium text-[var(--color-error)] mt-1">{validationErrors.academicScore}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  Score Scale
                </label>
                <select
                  value={draft.academicScoreType || 'CGPA (10-point)'}
                  onChange={(e) =>
                    handleFieldChange('academicScoreType', e.target.value as StudentProfile['academicScoreType'])
                  }
                  aria-label="Academic Score Scale"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
                >
                  {ACADEMIC_SCORE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  Academic Honors
                </label>
                <input
                  type="text"
                  value={draft.academicAchievements || ''}
                  onChange={(e) => handleFieldChange('academicAchievements', e.target.value)}
                  placeholder="e.g., Dean's List, INSPIRE"
                  className="w-full min-h-[44px] bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-[var(--eiq-ink)] focus:outline-none"
                />
              </div>
            </div>
          </div>
        </details>
      </div>
    );
  };

  const renderSkillsForm = () => {
    const hasAdvancedSkillsError = Boolean(
      validationErrors.experienceMonths ||
        validationErrors.githubUrl ||
        validationErrors.portfolioUrl ||
        validationErrors.linkedInUrl ||
        validationErrors.examQualifications ||
        Object.keys(validationErrors).some((k) => k.startsWith('exam_'))
    );

    return (
      <div className="space-y-6" data-testid="passport-form-skills">
        {/* Core Selectable Skill Cards */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)]">
              Skills You Already Have <span className="text-[var(--eiq-primary)]">*</span>
            </label>
            <span className="text-xs font-mono font-semibold text-[var(--eiq-primary)]">
              {draft.skills.length} selected
            </span>
          </div>

          <div className={styles.choiceGridCompact} role="group" aria-label="Core technical and domain skills">
            {POPULAR_SKILLS.map((skill) => {
              const active = draft.skills.includes(skill);
              return (
                <button
                  key={skill}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleFieldChange('skills', toggleItem(draft.skills, skill))}
                  className={styles.choiceCard}
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className={styles.choiceCardTitle}>{skill}</span>
                    {active && (
                      <span className="w-5 h-5 rounded-full bg-[var(--eiq-action)] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <span className={styles.choiceCardMeta}>
                    {active ? 'Included in Passport' : 'Tap to add'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <input
              type="text"
              value={customSkillInput}
              onChange={(e) => setCustomSkillInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomTag('skills', customSkillInput, () => setCustomSkillInput(''));
                }
              }}
              placeholder="Add another skill (e.g., Verilog, Figma, R)..."
              className="flex-1 min-w-0 min-h-[44px] bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-[var(--eiq-ink)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => addCustomTag('skills', customSkillInput, () => setCustomSkillInput(''))}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--eiq-soft-alt)] hover:bg-[var(--eiq-soft)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Skill
            </button>
          </div>

          {draft.skills.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {draft.skills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center gap-1.5 min-h-[36px] text-xs font-medium bg-[var(--eiq-soft)] text-[var(--eiq-ink)] border border-[var(--eiq-border-strong)] pl-3 pr-1.5 py-1 rounded-xl"
                >
                  <span>{skill}</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleFieldChange(
                        'skills',
                        draft.skills.filter((s) => s !== skill)
                      )
                    }
                    aria-label={`Remove ${skill}`}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--eiq-muted)] hover:text-[var(--color-error)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Progressive Disclosure: Advanced Technical, Learning Goals, Exam Passport & Portfolio */}
        <details
          className={`group ${styles.disclosurePanel}`}
          open={hasAdvancedSkillsError || mode === 'overview' ? true : undefined}
        >
          <summary className={styles.disclosureSummary}>
            <span className="flex items-center gap-2">
              <span>Advanced &amp; optional skills, Exam Passport &amp; links</span>
              <span className="text-xs font-normal text-[var(--eiq-muted)]">
                (Languages, learning goals, NQT/GATE, URLs)
              </span>
            </span>
            <ChevronDown className="w-4 h-4 text-[var(--eiq-muted)] transition-transform group-open:rotate-180 shrink-0" />
          </summary>

          <div className={`${styles.disclosureBody} space-y-6`}>
            {/* Programming Languages & Tools */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-2">
                  Programming Languages
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PROGRAMMING_LANGUAGE_OPTIONS.map((lang) => {
                    const active = (draft.programmingLanguages || []).includes(lang);
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() =>
                          handleFieldChange(
                            'programmingLanguages',
                            toggleItem(draft.programmingLanguages || [], lang)
                          )
                        }
                        className={`min-h-[42px] text-xs px-3.5 py-2 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border-[var(--eiq-primary)] font-semibold'
                            : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                        }`}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-2">
                  Tools &amp; Frameworks
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {TOOLS_AND_TECH_OPTIONS.map((tool) => {
                    const active = (draft.toolsAndTechnologies || []).includes(tool);
                    return (
                      <button
                        key={tool}
                        type="button"
                        onClick={() =>
                          handleFieldChange(
                            'toolsAndTechnologies',
                            toggleItem(draft.toolsAndTechnologies || [], tool)
                          )
                        }
                        className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--eiq-ice)] text-[var(--eiq-blue)] border-[var(--eiq-blue)] font-semibold'
                            : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                        }`}
                      >
                        {tool}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Non-technical Skills & Areas of Interest */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-[var(--eiq-border)]">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-2">
                  Professional &amp; Research Skills
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {NON_TECHNICAL_SKILLS_OPTIONS.map((skill) => {
                    const active = (draft.nonTechnicalSkills || []).includes(skill);
                    return (
                      <button
                        key={skill}
                        type="button"
                        onClick={() =>
                          handleFieldChange(
                            'nonTechnicalSkills',
                            toggleItem(draft.nonTechnicalSkills || [], skill)
                          )
                        }
                        className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border-[var(--eiq-primary)] font-semibold'
                            : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                        }`}
                      >
                        {skill}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-2">
                  Domain Areas
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {AREAS_OF_INTEREST_OPTIONS.map((area) => {
                    const active = (draft.areasOfInterest || []).includes(area);
                    return (
                      <button
                        key={area}
                        type="button"
                        onClick={() =>
                          handleFieldChange('areasOfInterest', toggleItem(draft.areasOfInterest || [], area))
                        }
                        className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border-[var(--eiq-primary)] font-semibold'
                            : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                        }`}
                      >
                        {area}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Growth Goals (Skills User Wants to Learn Next) */}
            <div className="rounded-2xl bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-blue)]">
                  Skills to Learn Next (Separate from Current Eligibility)
                </label>
                <span className="text-xs text-[var(--eiq-muted)]">Guides training programs</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {POPULAR_SKILLS_TO_LEARN.map((item) => {
                  const active = (draft.skillsToLearn || []).includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() =>
                        handleFieldChange('skillsToLearn', toggleItem(draft.skillsToLearn || [], item))
                      }
                      className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--eiq-ice)] text-[var(--eiq-blue)] border-[var(--eiq-blue)] font-semibold'
                          : 'bg-[var(--eiq-surface)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {item}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customSkillToLearnInput}
                  onChange={(e) => setCustomSkillToLearnInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTag('skillsToLearn', customSkillToLearnInput, () =>
                        setCustomSkillToLearnInput('')
                      );
                    }
                  }}
                  placeholder="Add a learning goal..."
                  className="flex-1 bg-[var(--eiq-surface)] border border-[var(--eiq-border)] focus:border-[var(--eiq-blue)] rounded-xl px-3.5 py-2 text-sm text-[var(--eiq-ink)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomTag('skillsToLearn', customSkillToLearnInput, () => setCustomSkillToLearnInput(''))
                  }
                  className="px-3.5 py-2 rounded-xl bg-[var(--eiq-surface)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] cursor-pointer"
                >
                  Add Goal
                </button>
              </div>
            </div>

            {/* Experience & Exam Passport */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--eiq-border)]">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-1.5">
                  Formal Experience (Months)
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={draft.experienceMonths}
                  onChange={(e) => handleFieldChange('experienceMonths', Number(e.target.value))}
                  aria-label="Experience Months"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm font-mono text-[var(--eiq-ink)] focus:outline-none"
                />
                {validationErrors.experienceMonths && (
                  <p className="text-xs font-medium text-[var(--color-error)] mt-1">{validationErrors.experienceMonths}</p>
                )}
              </div>

              <div className="md:col-span-2 pt-2">
                <ExamPassportEditor
                  qualifiedExams={draft.qualifiedExams}
                  examQualifications={draft.examQualifications}
                  onChange={handleExamQualificationsChange}
                  validationErrors={validationErrors}
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  Project or Internship Summary (Optional)
                </label>
                <textarea
                  rows={2}
                  value={draft.experienceSummary || ''}
                  onChange={(e) => handleFieldChange('experienceSummary', e.target.value)}
                  placeholder="Briefly note internships, research projects, or open-source work..."
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2 text-sm text-[var(--eiq-ink)] focus:outline-none"
                />
              </div>
            </div>

            {/* Optional Proof URLs */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[var(--eiq-border)]">
              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  GitHub URL
                </label>
                <input
                  type="url"
                  value={draft.githubUrl || ''}
                  onChange={(e) => handleFieldChange('githubUrl', e.target.value)}
                  placeholder="https://github.com/username"
                  aria-label="GitHub URL"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2 text-sm text-[var(--eiq-ink)] focus:outline-none"
                />
                {validationErrors.githubUrl && (
                  <p className="text-xs font-medium text-[var(--color-error)] mt-1">{validationErrors.githubUrl}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  Portfolio URL
                </label>
                <input
                  type="url"
                  value={draft.portfolioUrl || ''}
                  onChange={(e) => handleFieldChange('portfolioUrl', e.target.value)}
                  placeholder="https://yourportfolio.dev"
                  aria-label="Portfolio URL"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2 text-sm text-[var(--eiq-ink)] focus:outline-none"
                />
                {validationErrors.portfolioUrl && (
                  <p className="text-xs font-medium text-[var(--color-error)] mt-1">{validationErrors.portfolioUrl}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5">
                  LinkedIn URL
                </label>
                <input
                  type="url"
                  value={draft.linkedInUrl || ''}
                  onChange={(e) => handleFieldChange('linkedInUrl', e.target.value)}
                  placeholder="https://linkedin.com/in/username"
                  aria-label="LinkedIn URL"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2 text-sm text-[var(--eiq-ink)] focus:outline-none"
                />
                {validationErrors.linkedInUrl && (
                  <p className="text-xs font-medium text-[var(--color-error)] mt-1">{validationErrors.linkedInUrl}</p>
                )}
              </div>
            </div>
          </div>
        </details>
      </div>
    );
  };

  const renderGoalsForm = () => {
    return (
      <div className="space-y-6" data-testid="passport-form-goals">
        {/* 1. Opportunity Interests Cards */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)]">
              Interests &amp; Tracks <span className="text-[var(--eiq-primary)]">*</span>
            </label>
            <span className="text-xs font-mono font-semibold text-[var(--eiq-primary)]">
              {(draft.opportunityTypesOfInterest || []).length} selected
            </span>
          </div>
          <div className={styles.choiceGrid} role="group" aria-label="Opportunity tracks of interest">
            {OPPORTUNITY_TYPES_OF_INTEREST_OPTIONS.map((type) => {
              const active = (draft.opportunityTypesOfInterest || []).includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    handleFieldChange(
                      'opportunityTypesOfInterest',
                      toggleItem(draft.opportunityTypesOfInterest || [], type)
                    )
                  }
                  className={styles.choiceCard}
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className={styles.choiceCardTitle}>{type}</span>
                    {active && (
                      <span className="w-5 h-5 rounded-full bg-[var(--eiq-action)] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <span className={styles.choiceCardMeta}>
                    {OPPORTUNITY_TRACK_DESCRIPTORS[type] || 'Verified openings'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Career Goal Cards */}
        <div className="space-y-3 pt-4 border-t border-[var(--eiq-border)]">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)]">
              Career Goals
            </label>
            <span className="text-xs text-[var(--eiq-muted)]">Pick a focus or write your own</span>
          </div>
          <div className={styles.choiceGrid} role="group" aria-label="Career goal focus cards">
            {CAREER_GOAL_PRESETS.map((goal) => {
              const active = (draft.careerGoals || '').trim() === goal.statement;
              return (
                <button
                  key={goal.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    handleFieldChange('careerGoals', active ? '' : goal.statement)
                  }
                  className={styles.choiceCard}
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className={styles.choiceCardTitle}>{goal.title}</span>
                    {active && (
                      <span className="w-5 h-5 rounded-full bg-[var(--eiq-action)] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <span className={styles.choiceCardMeta}>{goal.statement}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-1">
            <label
              htmlFor="passport-custom-goal-input"
              className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1.5"
            >
              Custom Career Goal Statement (Optional)
            </label>
            <input
              id="passport-custom-goal-input"
              type="text"
              value={draft.careerGoals || ''}
              onChange={(e) => handleFieldChange('careerGoals', e.target.value)}
              placeholder="e.g., Land a summer product engineering internship in 2027"
              className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
            />
          </div>
        </div>

        {/* 3. Progressive Disclosure: Catalog Categories, Roles & Industries */}
        <details
          className={`group ${styles.disclosurePanel}`}
          open={mode === 'overview' ? true : undefined}
        >
          <summary className={styles.disclosureSummary}>
            <span className="flex items-center gap-2">
              <span>Refine categories, target roles &amp; industries</span>
              <span className="text-xs font-normal text-[var(--eiq-muted)]">(Optional)</span>
            </span>
            <ChevronDown className="w-4 h-4 text-[var(--eiq-muted)] transition-transform group-open:rotate-180 shrink-0" />
          </summary>

          <div className={`${styles.disclosureBody} space-y-5`}>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-2">
                Catalog Categories
              </label>
              <div className="flex flex-wrap gap-2">
                {OPPORTUNITY_CATEGORIES.map((cat) => {
                  const active = draft.interests.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => handleFieldChange('interests', toggleItem(draft.interests, cat))}
                      className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--eiq-ice)] text-[var(--eiq-blue)] border-[var(--eiq-blue)] font-semibold'
                          : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                      }`}
                    >
                      {active ? '✓ ' : ''}
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-[var(--eiq-border)]">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-2">
                  Preferred Roles
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PREFERRED_ROLES_OPTIONS.map((role) => {
                    const active = (draft.preferredRoles || []).includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() =>
                          handleFieldChange('preferredRoles', toggleItem(draft.preferredRoles || [], role))
                        }
                        className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border-[var(--eiq-primary)] font-semibold'
                            : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                        }`}
                      >
                        {role}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-2">
                  Preferred Industries
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PREFERRED_INDUSTRIES_OPTIONS.map((ind) => {
                    const active = (draft.preferredIndustries || []).includes(ind);
                    return (
                      <button
                        key={ind}
                        type="button"
                        onClick={() =>
                          handleFieldChange(
                            'preferredIndustries',
                            toggleItem(draft.preferredIndustries || [], ind)
                          )
                        }
                        className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border-[var(--eiq-primary)] font-semibold'
                            : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                        }`}
                      >
                        {ind}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </details>
      </div>
    );
  };

  const renderPreferencesForm = () => {
    return (
      <div className="space-y-6" data-testid="passport-form-preferences">
        {/* 1. Work Mode Cards */}
        <div className="space-y-2.5">
          <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)]">
            Preferred Work Modes <span className="text-[var(--eiq-primary)]">*</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="group" aria-label="Preferred Work Modes">
            {WORK_MODE_CARDS.map(({ mode: wm, caption, icon: Icon }) => {
              const active = draft.preferredWorkModes.includes(wm);
              return (
                <button
                  key={wm}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    handleFieldChange('preferredWorkModes', toggleItem(draft.preferredWorkModes, wm))
                  }
                  className={styles.choiceCard}
                >
                  <div className="w-full flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2">
                      <Icon className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" />
                      <span className={styles.choiceCardTitle}>{wm}</span>
                    </span>
                    {active && (
                      <span className="w-5 h-5 rounded-full bg-[var(--eiq-action)] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <span className={styles.choiceCardMeta}>{caption}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Preferred Locations */}
        <div className="space-y-2.5 pt-2 border-t border-[var(--eiq-border)]">
          <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)]">
            Preferred Locations Across India
          </label>
          <div className="flex flex-wrap gap-2">
            {INDIAN_LOCATION_OPTIONS.map((loc) => {
              const active = draft.preferredLocations.includes(loc);
              return (
                <button
                  key={loc}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    handleFieldChange('preferredLocations', toggleItem(draft.preferredLocations, loc))
                  }
                  className={`text-xs px-3.5 py-2 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--eiq-ice)] text-[var(--eiq-blue)] border-[var(--eiq-blue)] font-semibold'
                      : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                  }`}
                >
                  {active ? '✓ ' : '+ '}
                  {loc}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Progressive Disclosure: Relocation, Alert Cadence & Optional Scholarship Criteria */}
        <details
          className={`group ${styles.disclosurePanel}`}
          open={mode === 'overview' ? true : undefined}
        >
          <summary className={styles.disclosureSummary}>
            <span className="flex items-center gap-2">
              <span>Advanced &amp; optional preferences</span>
              <span className="text-xs font-normal text-[var(--eiq-muted)]">
                (Relocation, digest cadence, optional scholarship context)
              </span>
            </span>
            <ChevronDown className="w-4 h-4 text-[var(--eiq-muted)] transition-transform group-open:rotate-180 shrink-0" />
          </summary>

          <div className={`${styles.disclosureBody} space-y-5`}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-1.5">
                  Willingness to Relocate
                </label>
                <select
                  value={draft.willingToRelocate || 'Not specified'}
                  onChange={(e) =>
                    handleFieldChange(
                      'willingToRelocate',
                      e.target.value as StudentProfile['willingToRelocate']
                    )
                  }
                  aria-label="Willingness to Relocate"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
                >
                  <option value="Yes, open to relocate">Yes, open to relocate</option>
                  <option value="Prefer home city / remote">Prefer home city / remote</option>
                  <option value="Flexible for funded roles">Flexible for funded roles</option>
                  <option value="Not specified">Not specified</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-1.5">
                  Deadline Digest Cadence
                </label>
                <select
                  value={draft.digestFrequency}
                  onChange={(e) =>
                    handleFieldChange(
                      'digestFrequency',
                      e.target.value as StudentProfile['digestFrequency']
                    )
                  }
                  aria-label="Deadline Digest Cadence"
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] focus:border-[var(--eiq-primary)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--eiq-ink)] focus:outline-none"
                >
                  <option value="Paused">Paused</option>
                  <option value="Closing Soon Only">Closing soon only</option>
                  <option value="Daily">Daily Morning Brief</option>
                  <option value="Weekly">Weekly Digest</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)] mb-2">
                Reminder Triggers
              </label>
              <div className="flex flex-wrap gap-2">
                {DEADLINE_REMINDER_OPTIONS.map((rem) => {
                  const active = (draft.deadlineReminderPreferences || []).includes(rem);
                  return (
                    <button
                      key={rem}
                      type="button"
                      onClick={() =>
                        handleFieldChange(
                          'deadlineReminderPreferences',
                          toggleItem(draft.deadlineReminderPreferences || [], rem)
                        )
                      }
                      className={`text-xs px-3 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border-[var(--eiq-primary)] font-semibold'
                          : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border-[var(--eiq-border)]'
                      }`}
                    >
                      {active ? '✓ ' : ''}
                      {rem}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-[var(--eiq-primary)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-ink)]">
                    Optional Scholarship &amp; Public-Sector Eligibility Context
                  </h4>
                  <p className="text-xs text-[var(--eiq-muted)] mt-0.5">
                    Never inferred or required. Leaving any field as <span className="font-mono font-semibold text-[var(--eiq-ink)]">&quot;Not provided&quot;</span> simply flags it for manual confirmation and never lowers completeness.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1">
                    Citizenship (Optional)
                  </label>
                  <select
                    value={draft.nationalityEligibility || 'Not provided'}
                    onChange={(e) =>
                      handleFieldChange(
                        'nationalityEligibility',
                        e.target.value as StudentProfile['nationalityEligibility']
                      )
                    }
                    aria-label="Citizenship Eligibility"
                    className="w-full bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl px-3 py-2 text-xs text-[var(--eiq-ink)]"
                  >
                    <option value="Not provided">Not provided</option>
                    <option value="Indian Citizen / Domestic Applicant">
                      Indian Citizen / Domestic Applicant
                    </option>
                    <option value="NRI / OCI">NRI / OCI</option>
                    <option value="International Student">International Student</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1">
                    Age Bracket (Optional)
                  </label>
                  <select
                    value={draft.ageRangeEligibility || 'Not provided'}
                    onChange={(e) =>
                      handleFieldChange(
                        'ageRangeEligibility',
                        e.target.value as StudentProfile['ageRangeEligibility']
                      )
                    }
                    aria-label="Age Bracket Eligibility"
                    className="w-full bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl px-3 py-2 text-xs text-[var(--eiq-ink)]"
                  >
                    <option value="Not provided">Not provided</option>
                    <option value="Under 18">Under 18</option>
                    <option value="18–24 years">18–24 years</option>
                    <option value="25–28 years">25–28 years</option>
                    <option value="29+ years">29+ years</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1">
                    Women-in-STEM (Optional)
                  </label>
                  <select
                    value={draft.genderEligibility || 'Not provided'}
                    onChange={(e) =>
                      handleFieldChange(
                        'genderEligibility',
                        e.target.value as StudentProfile['genderEligibility']
                      )
                    }
                    aria-label="Gender Track Eligibility"
                    className="w-full bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl px-3 py-2 text-xs text-[var(--eiq-ink)]"
                  >
                    <option value="Not provided">Not provided</option>
                    <option value="Female / Women-in-STEM eligible">Female / Women-in-STEM eligible</option>
                    <option value="All / General">All / General</option>
                    <option value="Prefer not to say">Prefer not to say</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[var(--eiq-muted)] mb-1">
                    Income Band (Optional)
                  </label>
                  <select
                    value={draft.incomeBracketEligibility || 'Not provided'}
                    onChange={(e) =>
                      handleFieldChange(
                        'incomeBracketEligibility',
                        e.target.value as StudentProfile['incomeBracketEligibility']
                      )
                    }
                    aria-label="Income Band Eligibility"
                    className="w-full bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-xl px-3 py-2 text-xs text-[var(--eiq-ink)]"
                  >
                    <option value="Not provided">Not provided</option>
                    <option value="Under ₹2.5L / year">Under ₹2.5L / year</option>
                    <option value="Under ₹5L / year">Under ₹5L / year</option>
                    <option value="Under ₹8L / year">Under ₹8L / year</option>
                    <option value="Above ₹8L / year">Above ₹8L / year</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </details>
      </div>
    );
  };

  // ============================================================================
  // MODE 1: MULTI-STEP STUDENT ONBOARDING FLOW
  // ============================================================================
  if (mode === 'onboarding') {
    if (onboardingStage === 'intro') {
      return (
        <QuickPassport
          draft={draft}
          update={patch => setDraft(prev => ({ ...prev, ...patch }))}
          save={handleFinishOnboarding}
          busy={Boolean(isSavingProfile)}
          percent={completeness.overallPercentage}
          likelyCount={catalogImpact.likelyEligibleCount}
          totalCount={opportunities.length}
          advanced={() => setOnboardingStage('education')}
          explore={onExploreOpportunities}
          skipToOverview={() => setMode('overview')}
          error={statusBanner?.message}
        />
      );
    }

    if (onboardingStage === 'complete') {
      return (
        <div
          className="student-journey max-w-4xl mx-auto rounded-[28px] bg-[var(--eiq-surface)] border border-[var(--eiq-border)] p-6 sm:p-10 shadow-[var(--eiq-shadow)]"
          data-testid="onboarding-complete-screen"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-7 space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-success)] bg-[var(--color-success-bg)] border border-[var(--color-success-border)] px-3 py-1 rounded-full">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>Passport Saved</span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-bold font-display text-[var(--eiq-ink)] tracking-tight">
                Your Eligibility Passport is <em className="sj-serif-accent text-[var(--eiq-primary)]">ready.</em>
              </h1>
              <p className="text-sm sm:text-base text-[var(--eiq-muted)] leading-relaxed">
                We evaluated <span className="font-mono font-bold text-[var(--eiq-ink)]">{opportunities.length}</span> verified opportunities against your Passport rules.
              </p>
            </div>
            <div className="md:col-span-5 flex justify-center">
              <OnboardingCompleteArtwork className="w-full max-w-[240px]" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-7">
            <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4">
              <div className="text-xs font-semibold text-[var(--eiq-muted)]">Likely eligible</div>
              <div className="text-2xl font-bold font-mono text-[var(--color-success)] mt-1 tabular-nums">
                {catalogImpact.likelyEligibleCount}
              </div>
            </div>
            <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4">
              <div className="text-xs font-semibold text-[var(--eiq-muted)]">More info needed</div>
              <div className="text-2xl font-bold font-mono text-[var(--color-warning-text)] mt-1 tabular-nums">
                {catalogImpact.moreInfoNeededCount}
              </div>
            </div>
            <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4">
              <div className="text-xs font-semibold text-[var(--eiq-muted)]">Potential mismatch</div>
              <div className="text-2xl font-bold font-mono text-[var(--color-error)] mt-1 tabular-nums">
                {catalogImpact.potentialMismatchCount}
              </div>
            </div>
            <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4">
              <div className="text-xs font-semibold text-[var(--eiq-muted)]">Completeness</div>
              <div className="text-2xl font-bold font-mono text-[var(--eiq-primary)] mt-1 tabular-nums">
                {completeness.overallPercentage}%
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onExploreOpportunities}
              data-testid="complete-explore-opportunities-btn"
              className="px-6 py-3 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-sm font-semibold inline-flex items-center gap-2 transition-all shadow-[var(--eiq-shadow-glow)] cursor-pointer"
            >
              <span>Explore matching opportunities</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('overview');
                setOnboardingStage('intro');
              }}
              data-testid="complete-view-passport-btn"
              className="px-5 py-3 rounded-xl bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border-strong)] text-sm font-semibold text-[var(--eiq-ink)] transition-all cursor-pointer"
            >
              View my Passport
            </button>
          </div>
        </div>
      );
    }

    // Active Multi-Step Wizard (Education -> Skills -> Goals -> Preferences -> Review)
    const activeStepIndex = ONBOARDING_STEPS_META.findIndex((s) => s.id === onboardingStage);
    const activeStepMeta = ONBOARDING_STEPS_META[activeStepIndex] || ONBOARDING_STEPS_META[0];

    return (
      <div className="eiq-onboarding-wizard student-journey max-w-4xl mx-auto space-y-5" data-testid="onboarding-wizard-container">
        {/* Top Progress Header */}
        <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-[24px] p-5 sm:p-6 shadow-[var(--eiq-shadow-sm)]">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <span className="text-xs font-mono font-semibold uppercase tracking-wider text-[var(--eiq-primary)]">
                Step {activeStepIndex + 1} of {ONBOARDING_STEPS_META.length}
              </span>
              <h2 className="text-xl sm:text-2xl font-bold font-display text-[var(--eiq-ink)] mt-0.5">
                {activeStepMeta.title}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--eiq-muted)] mt-0.5">{activeStepMeta.subtitle}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right">
                <div className="text-xs text-[var(--eiq-muted)]">Completeness</div>
                <div className="text-sm font-mono font-bold text-[var(--eiq-primary)] tabular-nums">
                  {completeness.overallPercentage}%
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMode('overview')}
                className="text-xs font-semibold text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] px-3.5 py-2 rounded-xl bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] cursor-pointer"
              >
                Passport Overview
              </button>
            </div>
          </div>

          <div
            className="eiq-onboarding-progress"
            role="progressbar"
            aria-label="Questionnaire step"
            aria-valuemin={1}
            aria-valuemax={ONBOARDING_STEPS_META.length}
            aria-valuenow={activeStepIndex + 1}
          >
            <span style={{ width: ((activeStepIndex + 1) / ONBOARDING_STEPS_META.length) * 100 + '%' }} />
          </div>

          {/* Step Indicator Bar */}
          <nav aria-label="Onboarding steps" className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {ONBOARDING_STEPS_META.map((step, index) => {
              const isCurrent = step.id === onboardingStage;
              const isCompleted = index < activeStepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => {
                    setValidationErrors({});
                    setStatusBanner(null);
                    setOnboardingStage(step.id);
                  }}
                  aria-current={isCurrent ? 'step' : undefined}
                  data-testid={`onboarding-step-tab-${step.id}`}
                  className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                    isCurrent
                      ? 'bg-[var(--eiq-soft)] border-[var(--eiq-primary)] text-[var(--eiq-ink)]'
                      : isCompleted
                        ? 'bg-[var(--eiq-canvas)] border-[var(--eiq-border-strong)] text-[var(--eiq-ink)]'
                        : 'bg-[var(--eiq-canvas)] border-[var(--eiq-border)] text-[var(--eiq-muted)]'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-mono mb-0.5">
                    <span>0{index + 1}</span>
                    {isCompleted && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-success)]" />}
                  </div>
                  <div className="text-xs font-semibold truncate">{step.shortLabel}</div>
                </button>
              );
            })}
          </nav>
        </div>

        {statusBanner && (
          <div
            role={statusBanner.type === 'error' ? 'alert' : 'status'}
            className={`rounded-2xl px-4 py-3 border text-xs font-semibold flex items-center justify-between ${
              statusBanner.type === 'error'
                ? 'bg-[var(--color-error-bg)] border-[var(--color-error-border)] text-[var(--color-error)]'
                : 'bg-[var(--color-success-bg)] border-[var(--color-success-border)] text-[var(--color-success)]'
            }`}
          >
            <span>{statusBanner.message}</span>
            <button type="button" onClick={() => setStatusBanner(null)} aria-label="Dismiss message" className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active Step Body */}
        <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-[24px] p-5 sm:p-7 shadow-[var(--eiq-shadow-sm)]">
          <motion.div
            key={onboardingStage}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
          >
            {onboardingStage === 'education' && renderEducationForm()}
            {onboardingStage === 'skills' && renderSkillsForm()}
            {onboardingStage === 'goals' && renderGoalsForm()}
            {onboardingStage === 'preferences' && renderPreferencesForm()}

            {onboardingStage === 'review' && (
              <div className="space-y-5" data-testid="passport-onboarding-review">
                <div className="bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-primary)]">
                      Passport Readiness Summary ({completeness.overallPercentage}%)
                    </div>
                    <p className="text-xs text-[var(--eiq-muted)] mt-1">{completeness.calculationExplanation}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono font-semibold">
                    <span className="px-3 py-1 rounded-xl bg-[var(--color-success-bg)] text-[var(--color-success)] border border-[var(--color-success-border)]">
                      {catalogImpact.likelyEligibleCount} Likely Eligible
                    </span>
                    <span className="px-3 py-1 rounded-xl bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] border border-[var(--color-warning-border)]">
                      {catalogImpact.moreInfoNeededCount} More Info Needed
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-ink)]">
                        1. Education
                      </span>
                      <button
                        type="button"
                        onClick={() => setOnboardingStage('education')}
                        className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                    </div>
                    <dl className="space-y-1 text-xs text-[var(--eiq-muted)]">
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Status:</span> {draft.educationStatus} ({draft.academicStage})
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Degree &amp; Stream:</span> {draft.degree} · {draft.branch || 'Not specified'}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Institution:</span> {draft.institution || 'Optional, not provided'}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Graduation Year:</span>{' '}
                        <span className="font-mono">{draft.graduationYear}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Academic Score:</span>{' '}
                        {draft.academicScore
                          ? `${draft.academicScore} (${draft.academicScoreType})`
                          : 'Optional, not provided'}
                      </div>
                    </dl>
                  </div>

                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-ink)]">
                        2. Skills &amp; Experience
                      </span>
                      <button
                        type="button"
                        onClick={() => setOnboardingStage('skills')}
                        className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                    </div>
                    <div className="space-y-1.5 text-xs text-[var(--eiq-muted)]">
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Current Skills ({draft.skills.length}):</span>{' '}
                        {draft.skills.length > 0 ? draft.skills.join(', ') : 'None added yet'}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Skills to Learn:</span>{' '}
                        {(draft.skillsToLearn || []).length > 0
                          ? draft.skillsToLearn?.join(', ')
                          : 'Optional, none listed'}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Experience:</span> {draft.experienceMonths} months
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Exam Passport:</span>{' '}
                        {(draft.examQualifications || []).length > 0
                          ? (draft.examQualifications || [])
                              .map((rec) =>
                                [rec.exam, rec.paper, rec.score, rec.year].filter(Boolean).join(' · ')
                              )
                              .join(' | ')
                          : 'Optional, none listed'}
                      </div>
                    </div>
                  </div>

                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-ink)]">
                        3. Goals &amp; Interests
                      </span>
                      <button
                        type="button"
                        onClick={() => setOnboardingStage('goals')}
                        className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                    </div>
                    <div className="space-y-1.5 text-xs text-[var(--eiq-muted)]">
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Tracks:</span>{' '}
                        {(draft.opportunityTypesOfInterest || []).join(', ') || 'None selected'}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Career Goal:</span>{' '}
                        {draft.careerGoals || 'Optional, open'}
                      </div>
                    </div>
                  </div>

                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-2xl p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-ink)]">
                        4. Preferences &amp; Alerts
                      </span>
                      <button
                        type="button"
                        onClick={() => setOnboardingStage('preferences')}
                        className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                    </div>
                    <div className="space-y-1.5 text-xs text-[var(--eiq-muted)]">
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Work Modes:</span>{' '}
                        {draft.preferredWorkModes.join(', ') || 'None selected'}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Locations:</span>{' '}
                        {draft.preferredLocations.join(', ') || 'Pan-India'}
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--eiq-ink)]">Digest:</span> {draft.digestFrequency}
                      </div>
                    </div>
                  </div>
                </div>

                {!isAuthenticated && (
                  <div className="bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[var(--eiq-muted)]">
                      <span className="font-semibold text-[var(--eiq-ink)]">Guest Session Continuity:</span>{' '}
                      Saves immediately on this device. Sign in anytime to sync across devices.
                    </div>
                    {onOpenSignIn && (
                      <button
                        type="button"
                        onClick={onOpenSignIn}
                        className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
                      >
                        Sign in / Create account
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </motion.div>

          {/* Wizard Footer Actions */}
          <div className="mt-6 pt-5 border-t border-[var(--eiq-border)] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleStepBack(onboardingStage)}
              className="px-4 py-2.5 rounded-xl bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Previous Step</span>
            </button>

            <div className="flex flex-wrap items-center gap-3">
              {onboardingStage !== 'review' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setOnboardingStage('review')}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] cursor-pointer"
                  >
                    Skip to Review
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepNext(onboardingStage)}
                    data-testid="onboarding-next-step-btn"
                    className="px-5 py-2.5 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[var(--eiq-shadow-glow)] cursor-pointer"
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={isSavingProfile}
                  onClick={handleFinishOnboarding}
                  data-testid="onboarding-finish-btn"
                  className="px-6 py-2.5 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-bold inline-flex items-center gap-2 shadow-[var(--eiq-shadow-glow)] cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSavingProfile ? 'Saving Passport...' : 'Complete & Save Passport'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 2: MODERN GAMIFIED PASSPORT OVERVIEW & TABBED SECTION HUB
  // ============================================================================
  const milestone = getPassportMilestone(completeness.overallPercentage);
  const ringRadius = 39;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completeness.overallPercentage / 100);
  const totalEvaluated = Math.max(1, opportunities.length);
  const examCount = normalizedProfile.examQualifications?.length || normalizedProfile.qualifiedExams.length;
  const tracksCount = (normalizedProfile.opportunityTypesOfInterest || []).length || normalizedProfile.interests.length;
  const hasCoreEducation = Boolean(normalizedProfile.degree && normalizedProfile.graduationYear);
  const hasSkillsOrExams = normalizedProfile.skills.length > 0 || examCount > 0;
  const hasGoals = tracksCount > 0 || Boolean(normalizedProfile.careerGoals);
  const hasPrefs = normalizedProfile.preferredWorkModes.length > 0 || normalizedProfile.preferredLocations.length > 0;
  const unlockedStamps = [hasCoreEducation, hasSkillsOrExams, hasGoals, hasPrefs].filter(Boolean).length;

  const passportTabs: {
    id: PassportSectionId;
    label: string;
    shortBadge: string;
    unlocked: boolean;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'education',
      label: 'Education',
      shortBadge: hasCoreEducation ? String(normalizedProfile.graduationYear) : 'Add',
      unlocked: hasCoreEducation,
      icon: GraduationCap,
    },
    {
      id: 'skills',
      label: 'Skills & Exams',
      shortBadge: String(normalizedProfile.skills.length + examCount),
      unlocked: hasSkillsOrExams,
      icon: Code2,
    },
    {
      id: 'goals',
      label: 'Career Goals',
      shortBadge: tracksCount > 0 ? String(tracksCount) : 'Add',
      unlocked: hasGoals,
      icon: Compass,
    },
    {
      id: 'preferences',
      label: 'Preferences',
      shortBadge: hasPrefs ? `${normalizedProfile.preferredWorkModes.length}` : 'Add',
      unlocked: hasPrefs,
      icon: SlidersHorizontal,
    },
  ];

  return (
    <div className="student-journey space-y-5" data-testid="eligibility-passport-overview">
      {/* Compact Header */}
      <div className="student-page-heading">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--eiq-primary)] mb-1">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Your opportunity profile</span>
            </p>
            <h1 className="text-2xl sm:text-4xl font-bold font-display text-[var(--eiq-ink)] tracking-tight text-balance">
              Eligibility <em className="sj-serif-accent text-[var(--eiq-primary)]">Passport</em>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!showResetConfirm ? (
              <button
                type="button"
                onClick={() => setShowResetConfirm(true)}
                data-testid="reset-passport-trigger-btn"
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-transparent hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Start fresh</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--color-error-bg)] border border-[var(--color-error-border)] text-xs">
                <span className="font-semibold text-[var(--color-error)] whitespace-nowrap">Clear all fields?</span>
                <button
                  type="button"
                  disabled={isSavingProfile}
                  onClick={handleResetPassport}
                  data-testid="confirm-reset-passport-btn"
                  className="px-2.5 py-1 rounded-lg bg-[var(--color-error)] text-white font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  {isSavingProfile ? 'Clearing…' : 'Yes, clear'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(false)}
                  className="px-2 py-1 rounded-lg text-[var(--eiq-ink)] font-semibold hover:underline cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setMode('onboarding');
                setOnboardingStage('intro');
              }}
              data-testid="launch-guided-onboarding-btn"
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--eiq-surface)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--eiq-primary)]" aria-hidden="true" />
              <span>Guided setup</span>
            </button>

            <button
              type="button"
              onClick={onExploreOpportunities}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-[var(--eiq-shadow-glow)] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <span>Explore matches</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Gamified Qualification Wallet Hero */}
      <section
        className={walletStyles.passportHeroShell}
        aria-label="Qualification wallet"
        data-testid="qualification-wallet"
      >
        <div className={walletStyles.passportHeroTop}>
          {/* Animated Ring + Core Identity */}
          <div className={walletStyles.passportIdentityCard}>
            <div className={walletStyles.passportRingWrap}>
              <svg viewBox="0 0 92 92" className="w-full h-full -rotate-90" aria-hidden="true">
                <circle
                  cx="46"
                  cy="46"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  className="text-[var(--eiq-primary)]/15"
                  strokeWidth="8"
                />
                <motion.circle
                  cx="46"
                  cy="46"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  className="text-[var(--eiq-primary)]"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  initial={prefersReducedMotion ? false : { strokeDashoffset: ringCircumference }}
                  animate={{ strokeDashoffset: ringOffset }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.7, ease: [0.16, 1, 0.3, 1] }}
                />
              </svg>
              <div className={walletStyles.passportRingCenter}>
                <span
                  className="text-xl font-display font-bold tabular-nums text-[#17132d] dark:text-[#f7f4ff]"
                  data-testid="passport-completion-percentage"
                >
                  {completeness.overallPercentage}%
                </span>
                <span className="text-[11px] font-medium text-[#5030d5] dark:text-[#c4b5fd] tabular-nums">
                  {unlockedStamps}/4 stamps
                </span>
              </div>
            </div>

            <div className={walletStyles.passportIdentityMeta}>
              <div className="flex items-center gap-2 text-xs">
                <span className={walletStyles.passportIdentityKicker}>{milestone.title}</span>
                <span aria-hidden="true" className="text-[#463f62]/60 dark:text-[#d6ccef]/60">·</span>
                <span className="text-[#463f62] dark:text-[#d6ccef] font-mono tabular-nums">
                  {profile.lastUpdatedAt
                    ? new Date(profile.lastUpdatedAt).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                      })
                    : 'Not saved yet'}
                </span>
              </div>
              <h2 className={walletStyles.passportIdentityName}>
                {normalizedProfile.degree || 'Add your degree'}
              </h2>
              <p className={walletStyles.passportIdentitySub}>
                {hasCoreEducation
                  ? [
                      normalizedProfile.branch || 'Specialization not added',
                      `Class of ${normalizedProfile.graduationYear}`,
                      normalizedProfile.institution,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : milestone.subtitle}
              </p>
              <p className="text-xs text-[#463f62]/85 dark:text-[#d6ccef]/80 mt-2">
                Self-reported qualifications. Not an independently verified credential.
              </p>
            </div>
          </div>

          {/* 4 Interactive Passport Stamps */}
          <div className={walletStyles.stampGrid}>
            <button
              type="button"
              onClick={() => requestSelectTab('skills')}
              data-testid="wallet-tile-skills"
              data-unlocked={hasSkillsOrExams ? 'true' : 'false'}
              data-active={activeTab === 'skills' ? 'true' : 'false'}
              className={walletStyles.stampCard}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className={walletStyles.stampIconBox} aria-hidden="true">
                  <Code2 className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm font-display font-bold tabular-nums truncate">
                    {normalizedProfile.skills.length}{' '}
                    {normalizedProfile.skills.length === 1 ? 'skill' : 'skills'}
                  </strong>
                  <span className="block text-xs text-[var(--eiq-muted)] truncate">
                    {normalizedProfile.skills.length > 0 ? 'Skills unlocked' : 'Add skills'}
                  </span>
                </div>
              </div>
              {hasSkillsOrExams && <CheckCircle2 className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" />}
            </button>

            <button
              type="button"
              onClick={() => requestStartEditSection('skills')}
              data-testid="wallet-tile-exams"
              data-unlocked={examCount > 0 ? 'true' : 'false'}
              className={walletStyles.stampCard}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className={walletStyles.stampIconBox} aria-hidden="true">
                  <Award className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm font-display font-bold tabular-nums truncate">
                    {examCount} {examCount === 1 ? 'exam' : 'exams'}
                  </strong>
                  <span className="block text-xs text-[var(--eiq-muted)] truncate">
                    {examCount > 0 ? 'Exam Passport' : 'Optional bonus'}
                  </span>
                </div>
              </div>
              {examCount > 0 && <CheckCircle2 className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" />}
            </button>

            <button
              type="button"
              onClick={() => requestSelectTab('goals')}
              data-testid="wallet-tile-goals"
              data-unlocked={hasGoals ? 'true' : 'false'}
              data-active={activeTab === 'goals' ? 'true' : 'false'}
              className={walletStyles.stampCard}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className={walletStyles.stampIconBox} aria-hidden="true">
                  <Target className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm font-display font-bold truncate">
                    Career goals
                  </strong>
                  <span className="block text-xs text-[var(--eiq-muted)] tabular-nums truncate">
                    {tracksCount > 0 ? `${tracksCount} selected` : 'Pick tracks'}
                  </span>
                </div>
              </div>
              {hasGoals && <CheckCircle2 className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" />}
            </button>

            <button
              type="button"
              onClick={() => requestSelectTab('preferences')}
              data-testid="wallet-tile-preferences"
              data-unlocked={hasPrefs ? 'true' : 'false'}
              data-active={activeTab === 'preferences' ? 'true' : 'false'}
              className={walletStyles.stampCard}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className={walletStyles.stampIconBox} aria-hidden="true">
                  <SlidersHorizontal className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <strong className="block text-sm font-display font-bold truncate">
                    Preferences
                  </strong>
                  <span className="block text-xs text-[var(--eiq-muted)] truncate">
                    {normalizedProfile.preferredWorkModes.slice(0, 2).join(' · ') || 'Set mode'}
                  </span>
                </div>
              </div>
              {hasPrefs && <CheckCircle2 className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" />}
            </button>
          </div>
        </div>

        {/* Live Catalogue Impact Bar */}
        <div
          className={walletStyles.impactBarWrap}
          data-testid="passport-eligibility-breakdown"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--eiq-ink)]">
              Live fit across <span className="font-mono tabular-nums">{opportunities.length}</span> verified listings
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-[var(--eiq-muted)]">
              <span className="text-[var(--color-success)] font-semibold">
                {catalogImpact.likelyEligibleCount} eligible
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--color-warning-text)] font-semibold">
                {catalogImpact.moreInfoNeededCount} needs info
              </span>
              <span aria-hidden="true">·</span>
              <span>{catalogImpact.potentialMismatchCount} mismatch</span>
              {catalogImpact.notEvaluatedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{catalogImpact.notEvaluatedCount} pending degree</span>
                </>
              )}
            </div>
          </div>

          <div className={walletStyles.impactBarTrack} role="img" aria-label={`Eligibility breakdown: ${catalogImpact.likelyEligibleCount} likely eligible, ${catalogImpact.moreInfoNeededCount} needs info, ${catalogImpact.potentialMismatchCount} mismatch, ${catalogImpact.notEvaluatedCount} not evaluated`}>
            <motion.div
              className="h-full bg-[var(--color-success)]"
              initial={false}
              animate={{ width: `${(catalogImpact.likelyEligibleCount / totalEvaluated) * 100}%` }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
            />
            <motion.div
              className="h-full bg-amber-400"
              initial={false}
              animate={{ width: `${(catalogImpact.moreInfoNeededCount / totalEvaluated) * 100}%` }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
            />
            <motion.div
              className="h-full bg-rose-400/75"
              initial={false}
              animate={{ width: `${(catalogImpact.potentialMismatchCount / totalEvaluated) * 100}%` }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
            />
            <motion.div
              className="h-full bg-[var(--eiq-border-strong)]"
              initial={false}
              animate={{ width: `${(catalogImpact.notEvaluatedCount / totalEvaluated) * 100}%` }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.45, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
        </div>
      </section>

      {/* Status Banner */}
      {statusBanner && (
        <div
          role={statusBanner.type === 'error' ? 'alert' : 'status'}
          className={`rounded-2xl px-4 py-3 border text-xs font-semibold flex items-center justify-between ${
            statusBanner.type === 'error'
              ? 'bg-[var(--color-error-bg)] border-[var(--color-error-border)] text-[var(--color-error)]'
              : 'bg-[var(--color-success-bg)] border-[var(--color-success-border)] text-[var(--color-success)]'
          }`}
          data-testid="passport-status-banner"
        >
          <span>{statusBanner.message}</span>
          <button type="button" onClick={() => setStatusBanner(null)} aria-label="Dismiss banner" className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Unsaved Changes Protection Banner */}
      {pendingCancelConfirm && (
        <div
          className="bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
          data-testid="unsaved-changes-guard"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-warning-text)]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>You have unsaved changes in this section. Discard edits?</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPendingCancelConfirm(null)}
              className="px-3.5 py-2 rounded-xl bg-[var(--eiq-surface)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] cursor-pointer"
            >
              Keep Editing
            </button>
            <button
              type="button"
              onClick={confirmDiscardChanges}
              className="px-3.5 py-2 rounded-xl bg-[var(--color-error-bg)] border border-[var(--color-error-border)] text-xs font-semibold text-[var(--color-error)] cursor-pointer"
            >
              Discard Unsaved Changes
            </button>
          </div>
        </div>
      )}

      {/* Quick-Win Missions Strip */}
      {completeness.missingRecommendations.length > 0 && (
        <div className="space-y-2.5" data-testid="missing-optional-suggestions">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--eiq-muted)]">
            <Zap className="w-3.5 h-3.5 text-[var(--eiq-primary)]" aria-hidden="true" />
            <span>Quick wins to sharpen matches</span>
          </div>
          <div className={walletStyles.questStrip}>
            {completeness.missingRecommendations.slice(0, 3).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => requestStartEditSection(item.sectionId)}
                className={walletStyles.questCard}
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--eiq-ink)] truncate">{item.fieldLabel}</div>
                  <p className="text-xs text-[var(--eiq-muted)] mt-0.5 line-clamp-1">{item.whyItHelps}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Segmented Tab Rail */}
      <div className={walletStyles.passportTabBar} role="tablist" aria-label="Passport sections">
        {passportTabs.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => requestSelectTab(tab.id)}
              data-testid={`passport-tab-${tab.id}`}
              className={walletStyles.passportTabBtn}
            >
              {selected && (
                <motion.span
                  layoutId="passport-active-tab"
                  className={walletStyles.passportTabHighlight}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className={walletStyles.passportTabLabel}>
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{tab.label}</span>
                <span className={`text-xs font-mono tabular-nums ${selected ? 'text-white/80' : 'text-[var(--eiq-muted)]'}`}>
                  {tab.shortBadge}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Focused Single-Section Content Panel */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${activeTab}-${editingSection === activeTab ? 'edit' : 'view'}`}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.16, 1, 0.3, 1] }}
        >
          {activeTab === 'education' && (
            <section
              className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-[24px] p-5 sm:p-6 shadow-[var(--eiq-shadow-sm)]"
              data-testid="passport-section-education"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[var(--eiq-border)]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--eiq-soft)] border border-[var(--eiq-border-strong)] flex items-center justify-center text-[var(--eiq-primary)]">
                    <GraduationCap className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold font-display text-[var(--eiq-ink)]">Education</h2>
                    <p className="text-xs text-[var(--eiq-muted)]">Degree, branch, graduation batch, and optional score.</p>
                  </div>
                </div>
                {editingSection !== 'education' ? (
                  <button
                    type="button"
                    onClick={() => requestStartEditSection('education')}
                    data-testid="edit-section-education-btn"
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[var(--eiq-primary)]" />
                    <span>{hasCoreEducation ? 'Edit Education' : 'Add Education'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => requestCancelSection('education')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-muted)] cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => handleSaveSection('education')}
                      data-testid="save-section-education-btn"
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isSavingProfile ? 'Saving…' : 'Save Education'}
                    </button>
                  </div>
                )}
              </div>

              {editingSection === 'education' ? (
                renderEducationForm()
              ) : !hasCoreEducation ? (
                <div className="rounded-2xl border border-dashed border-[var(--eiq-border-strong)] bg-[var(--eiq-canvas)] p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-[var(--eiq-ink)]">No education details added yet</p>
                  <p className="text-xs text-[var(--eiq-muted)] max-w-md mx-auto">
                    Add your current stage, degree, and graduation year so EligibleIQ can check real batch and degree rules for you.
                  </p>
                  <button
                    type="button"
                    onClick={() => requestStartEditSection('education')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-semibold px-5 py-2.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add my education</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)]">Status &amp; Stage</div>
                    <div className="text-sm font-semibold text-[var(--eiq-ink)] mt-1">
                      {[normalizedProfile.educationStatus, normalizedProfile.academicStage].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)]">Degree &amp; Stream</div>
                    <div className="text-sm font-semibold text-[var(--eiq-ink)] mt-1">
                      {normalizedProfile.degree}{normalizedProfile.branch ? ` · ${normalizedProfile.branch}` : ''}
                    </div>
                  </div>
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)]">Institution &amp; Batch</div>
                    <div className="text-sm font-semibold text-[var(--eiq-ink)] mt-1">
                      {normalizedProfile.institution || 'Not listed'}{' '}
                      <span className="font-mono text-[var(--eiq-muted)]">({normalizedProfile.graduationYear})</span>
                    </div>
                  </div>
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)]">Academic Score</div>
                    <div className="text-sm font-semibold text-[var(--eiq-ink)] mt-1 font-mono tabular-nums">
                      {normalizedProfile.academicScore
                        ? `${normalizedProfile.academicScore} (${normalizedProfile.academicScoreType})`
                        : 'Optional'}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {activeTab === 'skills' && (
            <section
              className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-[24px] p-5 sm:p-6 shadow-[var(--eiq-shadow-sm)]"
              data-testid="passport-section-skills"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[var(--eiq-border)]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--eiq-ice)] border border-[var(--eiq-blue)]/30 flex items-center justify-center text-[var(--eiq-blue)]">
                    <Code2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold font-display text-[var(--eiq-ink)]">Skills &amp; Exam Passport</h2>
                    <p className="text-xs text-[var(--eiq-muted)]">Core skills, experience, proof links, and exam scorecards.</p>
                  </div>
                </div>
                {editingSection !== 'skills' ? (
                  <button
                    type="button"
                    onClick={() => requestStartEditSection('skills')}
                    data-testid="edit-section-skills-btn"
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[var(--eiq-blue)]" />
                    <span>{hasSkillsOrExams ? 'Edit Skills' : 'Add Skills'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => requestCancelSection('skills')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-muted)] cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => handleSaveSection('skills')}
                      data-testid="save-section-skills-btn"
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isSavingProfile ? 'Saving…' : 'Save Skills'}
                    </button>
                  </div>
                )}
              </div>

              {editingSection === 'skills' ? (
                renderSkillsForm()
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                      <div className="text-xs text-[var(--eiq-muted)] mb-2 tabular-nums">
                        Skills you have ({normalizedProfile.skills.length})
                      </div>
                      {normalizedProfile.skills.length > 0 ? (
                        <p className="text-sm font-medium text-[var(--eiq-ink)] leading-relaxed">
                          {normalizedProfile.skills.join(' · ')}
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => requestStartEditSection('skills')}
                          className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
                        >
                          + Tap to add your first skill
                        </button>
                      )}
                    </div>

                    <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                      <div className="text-xs text-[var(--eiq-muted)] mb-2">Experience &amp; links</div>
                      <div className="text-sm font-semibold text-[var(--eiq-ink)] tabular-nums">
                        {normalizedProfile.experienceMonths} months formal experience
                      </div>
                      <div className="text-xs text-[var(--eiq-muted)] mt-1 flex flex-wrap gap-2">
                        {normalizedProfile.githubUrl && <span className="text-[var(--eiq-blue)] font-semibold">GitHub added</span>}
                        {normalizedProfile.portfolioUrl && <span className="text-[var(--eiq-blue)] font-semibold">Portfolio added</span>}
                        {normalizedProfile.linkedInUrl && <span className="text-[var(--eiq-blue)] font-semibold">LinkedIn added</span>}
                        {!normalizedProfile.githubUrl && !normalizedProfile.portfolioUrl && !normalizedProfile.linkedInUrl && (
                          <span>No links added yet</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <ExamPassportOverview
                    examQualifications={normalizedProfile.examQualifications}
                    qualifiedExams={normalizedProfile.qualifiedExams}
                    opportunities={opportunities}
                    onManageExams={() => requestStartEditSection('skills')}
                  />
                </div>
              )}
            </section>
          )}

          {activeTab === 'goals' && (
            <section
              className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-[24px] p-5 sm:p-6 shadow-[var(--eiq-shadow-sm)]"
              data-testid="passport-section-goals"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[var(--eiq-border)]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--eiq-soft)] border border-[var(--eiq-border-strong)] flex items-center justify-center text-[var(--eiq-primary)]">
                    <Compass className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold font-display text-[var(--eiq-ink)]">Career Interests &amp; Goals</h2>
                    <p className="text-xs text-[var(--eiq-muted)]">Target tracks, categories, roles, and focus statement.</p>
                  </div>
                </div>
                {editingSection !== 'goals' ? (
                  <button
                    type="button"
                    onClick={() => requestStartEditSection('goals')}
                    data-testid="edit-section-goals-btn"
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[var(--eiq-primary)]" />
                    <span>{hasGoals ? 'Edit Goals' : 'Add Goals'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => requestCancelSection('goals')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-muted)] cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => handleSaveSection('goals')}
                      data-testid="save-section-goals-btn"
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isSavingProfile ? 'Saving…' : 'Save Goals'}
                    </button>
                  </div>
                )}
              </div>

              {editingSection === 'goals' ? (
                renderGoalsForm()
              ) : !hasGoals ? (
                <div className="rounded-2xl border border-dashed border-[var(--eiq-border-strong)] bg-[var(--eiq-canvas)] p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-[var(--eiq-ink)]">No career goals selected yet</p>
                  <p className="text-xs text-[var(--eiq-muted)] max-w-md mx-auto">
                    Tell us whether you are chasing internships, scholarships, hackathons, or research roles.
                  </p>
                  <button
                    type="button"
                    onClick={() => requestStartEditSection('goals')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-semibold px-5 py-2.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Pick my goals</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)] mb-1.5">Target tracks</div>
                    <p className="text-sm font-medium text-[var(--eiq-ink)] leading-relaxed">
                      {(normalizedProfile.opportunityTypesOfInterest || []).join(' · ') || 'None selected'}
                    </p>
                  </div>
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)] mb-1.5">Catalogue categories</div>
                    <p className="text-sm font-medium text-[var(--eiq-ink)] leading-relaxed">
                      {normalizedProfile.interests.join(' · ') || 'None selected'}
                    </p>
                  </div>
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)] mb-1.5">Roles &amp; focus</div>
                    <p className="text-sm text-[var(--eiq-ink)] leading-relaxed">
                      {(normalizedProfile.preferredRoles || []).join(', ') || 'Open to matching roles'}
                    </p>
                    {normalizedProfile.careerGoals && (
                      <p className="text-xs text-[var(--eiq-muted)] mt-2">&ldquo;{normalizedProfile.careerGoals}&rdquo;</p>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {activeTab === 'preferences' && (
            <section
              className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-[24px] p-5 sm:p-6 shadow-[var(--eiq-shadow-sm)]"
              data-testid="passport-section-preferences"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b border-[var(--eiq-border)]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] flex items-center justify-center text-[var(--color-warning-text)]">
                    <SlidersHorizontal className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold font-display text-[var(--eiq-ink)]">Preferences &amp; Context</h2>
                    <p className="text-xs text-[var(--eiq-muted)]">Work modes, cities, alert cadence, and optional scholarship context.</p>
                  </div>
                </div>
                {editingSection !== 'preferences' ? (
                  <button
                    type="button"
                    onClick={() => requestStartEditSection('preferences')}
                    data-testid="edit-section-preferences-btn"
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-ink)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[var(--color-warning-text)]" />
                    <span>{hasPrefs ? 'Edit Preferences' : 'Add Preferences'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => requestCancelSection('preferences')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-xs font-semibold text-[var(--eiq-muted)] cursor-pointer whitespace-nowrap"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSavingProfile}
                      onClick={() => handleSaveSection('preferences')}
                      data-testid="save-section-preferences-btn"
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {isSavingProfile ? 'Saving…' : 'Save Preferences'}
                    </button>
                  </div>
                )}
              </div>

              {editingSection === 'preferences' ? (
                renderPreferencesForm()
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)]">Work modes</div>
                    <div className="text-sm font-semibold text-[var(--eiq-ink)] mt-1">
                      {normalizedProfile.preferredWorkModes.join(' · ') || 'Not set'}
                    </div>
                  </div>
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)]">Preferred cities</div>
                    <div className="text-sm font-semibold text-[var(--eiq-ink)] mt-1">
                      {normalizedProfile.preferredLocations.join(', ') || 'Anywhere / Remote'}
                    </div>
                  </div>
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)]">Alert cadence</div>
                    <div className="text-sm font-semibold text-[var(--eiq-ink)] mt-1">
                      {normalizedProfile.digestFrequency}
                    </div>
                    {normalizedProfile.quietHours && (
                      <div className="text-xs text-[var(--eiq-muted)] mt-0.5 font-mono">
                        Quiet: {normalizedProfile.quietHours}
                      </div>
                    )}
                  </div>
                  <div className="bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-4">
                    <div className="text-xs text-[var(--eiq-muted)]">Optional context</div>
                    <div className="text-xs text-[var(--eiq-muted)] mt-1 space-y-0.5">
                      <div>Citizenship: {normalizedProfile.nationalityEligibility}</div>
                      <div>Income: {normalizedProfile.incomeBracketEligibility}</div>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
