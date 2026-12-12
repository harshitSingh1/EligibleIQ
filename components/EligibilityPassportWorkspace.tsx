'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { syncExamPassportFields } from '@/lib/passport/exam-passport';
import {
  ExamPassportEditor,
  ExamPassportOverview,
} from '@/components/career/ExamPassportCards';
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
  ExternalLink,
  Clock,
  Info,
  RefreshCw,
  BookOpen,
  Briefcase,
  Award,
  Globe,
  Lock,
} from 'lucide-react';
import {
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

function toggleItem<T>(list: T[] = [], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function EligibilityPassportWorkspace({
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
  const normalizedProfile = useMemo(() => normalizeStudentPassport(profile), [profile]);

  const [mode, setMode] = useState<'overview' | 'onboarding'>(() => {
    if (initialMode) return initialMode;
    return !profile.onboardingCompleted ? 'onboarding' : 'overview';
  });

  const [onboardingStage, setOnboardingStage] = useState<'intro' | OnboardingStepId | 'complete'>('intro');
  const [draft, setDraft] = useState<StudentProfile>(() => normalizeStudentPassport(profile));
  const [editingSection, setEditingSection] = useState<PassportSectionId | null>(initialFocusedSection);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(
    null
  );
  const [pendingCancelConfirm, setPendingCancelConfirm] = useState<PassportSectionId | 'switch' | null>(null);
  const [nextTargetSection, setNextTargetSection] = useState<PassportSectionId | null>(null);

  // Tag input states
  const [customSkillInput, setCustomSkillInput] = useState('');
  const [customSkillToLearnInput, setCustomSkillToLearnInput] = useState('');

  const completeness = useMemo(() => calculatePassportCompleteness(draft), [draft]);
  const catalogImpact = useMemo(
    () => summarizePassportCatalogImpact(opportunities, draft),
    [draft, opportunities]
  );

  // Dirty check for independent section editing
  const isDraftDirty = useMemo(() => {
    return JSON.stringify(normalizeStudentPassport(profile)) !== JSON.stringify(normalizeStudentPassport(draft));
  }, [profile, draft]);

  const handleFieldChange = <K extends keyof StudentProfile>(key: K, value: StudentProfile[K]) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      // Automatically keep academicStage harmonized when educationStatus or graduationYear changes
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
    // Validate core education & URLs before saving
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
    setDraft(updatedProfile);
    await onSaveProfile(updatedProfile);
    setOnboardingStage('complete');
    setStatusBanner(null);
  };

  const handleSaveSection = async (section: PassportSectionId) => {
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
    await onSaveProfile(updatedProfile);
    setEditingSection(null);
    setPendingCancelConfirm(null);
    setStatusBanner({
      type: 'success',
      message: `${
        ONBOARDING_STEPS_META.find((s) => s.id === section)?.shortLabel || 'Section'
      } saved. Eligibility checks updated across ${opportunities.length} opportunities.`,
    });
  };

  const requestStartEditSection = (target: PassportSectionId) => {
    if (editingSection && editingSection !== target && isDraftDirty) {
      setNextTargetSection(target);
      setPendingCancelConfirm('switch');
      return;
    }
    setValidationErrors({});
    setStatusBanner(null);
    setPendingCancelConfirm(null);
    setEditingSection(target);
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
      setEditingSection(nextTargetSection);
    } else {
      setEditingSection(null);
    }
    setPendingCancelConfirm(null);
    setNextTargetSection(null);
  };

  // ============================================================================
  // SHARED SECTION FORM RENDERERS (Used in both Onboarding & Inline Edit)
  // ============================================================================

  const renderEducationForm = () => {
    const isSchool = draft.educationStatus === 'School / Pre-university';
    const isGraduated = draft.educationStatus === 'Graduated / Alumni';

    return (
      <div className="space-y-5" data-testid="passport-form-education">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Current Education Status <span className="text-[#8B5CF6]">*</span>
            </label>
            <select
              value={draft.educationStatus || 'Undergraduate'}
              onChange={(e) =>
                handleFieldChange('educationStatus', e.target.value as StudentProfile['educationStatus'])
              }
              aria-label="Current Education Status"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            >
              {EDUCATION_STATUS_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Highest Completed Qualification
            </label>
            <select
              value={draft.highestQualification || 'Class 12 / Intermediate'}
              onChange={(e) => handleFieldChange('highestQualification', e.target.value)}
              aria-label="Highest Completed Qualification"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            >
              {HIGHEST_QUALIFICATION_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              {isSchool ? 'Current Program / Qualification' : 'Degree / Qualification Category'}{' '}
              <span className="text-[#8B5CF6]">*</span>
            </label>
            <select
              value={draft.degree}
              onChange={(e) => handleFieldChange('degree', e.target.value)}
              aria-label="Degree Category"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            >
              {DEGREE_OPTIONS.map((deg) => (
                <option key={deg} value={deg}>
                  {deg}
                </option>
              ))}
            </select>
            {validationErrors.degree && (
              <p className="text-xs text-[#F87171] mt-1">{validationErrors.degree}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              {isSchool ? 'Board / Track Name' : 'Specific Course Name (Optional)'}
            </label>
            <input
              type="text"
              value={draft.courseName || ''}
              onChange={(e) => handleFieldChange('courseName', e.target.value)}
              placeholder={isSchool ? 'e.g., CBSE Class 12 PCM' : 'e.g., B.Tech (Honours) in CSE'}
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            />
          </div>

          {!isSchool && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
                Stream / Specialization / Branch <span className="text-[#8B5CF6]">*</span>
              </label>
              <input
                type="text"
                value={draft.branch}
                onChange={(e) => handleFieldChange('branch', e.target.value)}
                placeholder="e.g., Computer Science & Engineering, ECE, Data Science"
                aria-label="Stream or Specialization"
                className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
              />
              {validationErrors.branch && (
                <p className="text-xs text-[#F87171] mt-1">{validationErrors.branch}</p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Institution / University / School Name <span className="text-[#64748B] font-normal">(Recommended)</span>
            </label>
            <input
              type="text"
              value={draft.institution}
              onChange={(e) => handleFieldChange('institution', e.target.value)}
              placeholder="e.g., National Institute of Technology (NIT)"
              aria-label="Institution Name"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            />
          </div>

          {!isGraduated && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
                Current Academic Stage / Year <span className="text-[#8B5CF6]">*</span>
              </label>
              <select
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
                className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
              >
                {ACADEMIC_STAGES.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              {isGraduated ? 'Graduation Year (Completed)' : 'Expected Graduation Year'}{' '}
              <span className="text-[#8B5CF6]">*</span>
            </label>
            <input
              type="number"
              min={2015}
              max={2035}
              value={draft.graduationYear || ''}
              onChange={(e) => handleFieldChange('graduationYear', Number(e.target.value))}
              aria-label="Graduation Year"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm font-mono text-[#F8FAFC] focus:outline-none"
            />
            {validationErrors.graduationYear && (
              <p className="text-xs text-[#F87171] mt-1">{validationErrors.graduationYear}</p>
            )}
          </div>
        </div>

        {/* Optional Academic Score & Achievements */}
        <div className="pt-4 border-t border-[#1E293B] grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Academic Score <span className="text-[#64748B] font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={draft.academicScore || ''}
              onChange={(e) => handleFieldChange('academicScore', e.target.value)}
              placeholder="e.g., 8.4 or 82%"
              aria-label="Academic Score"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm font-mono text-[#F8FAFC] focus:outline-none"
            />
            {validationErrors.academicScore && (
              <p className="text-xs text-[#F87171] mt-1">{validationErrors.academicScore}</p>
            )}
            <p className="text-[11px] text-[#64748B] mt-1">
              Never required to save. Used only when an opportunity lists a minimum CGPA/percentage cutoff.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Score Scale <span className="text-[#64748B] font-normal">(Optional)</span>
            </label>
            <select
              value={draft.academicScoreType || 'CGPA (10-point)'}
              onChange={(e) =>
                handleFieldChange('academicScoreType', e.target.value as StudentProfile['academicScoreType'])
              }
              aria-label="Academic Score Scale"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            >
              {ACADEMIC_SCORE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Academic Achievements <span className="text-[#64748B] font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={draft.academicAchievements || ''}
              onChange={(e) => handleFieldChange('academicAchievements', e.target.value)}
              placeholder="e.g., Dean's Merit List, INSPIRE Scholar"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            />
          </div>
        </div>
      </div>
    );
  };

  const renderSkillsForm = () => {
    return (
      <div className="space-y-6" data-testid="passport-form-skills">
        {/* Core Technical & Domain Skills User Has */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label className="text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Current Technical & Domain Skills (Skills You Have) <span className="text-[#8B5CF6]">*</span>
            </label>
            <span className="text-xs text-[#64748B]">{draft.skills.length} selected</span>
          </div>
          <p className="text-xs text-[#A7B4CC] mb-3">
            Used directly to check required technical competencies on internships, fellowships, and engineering roles.
          </p>
          <div className="flex flex-wrap gap-2 mb-3">
            {POPULAR_SKILLS.map((skill) => {
              const active = draft.skills.includes(skill);
              return (
                <button
                  key={skill}
                  type="button"
                  onClick={() => handleFieldChange('skills', toggleItem(draft.skills, skill))}
                  className={`text-xs px-3 py-1.5 rounded-lg border transition-all ${
                    active
                      ? 'bg-[#8B5CF6]/20 text-[#C4B5FD] border-[#8B5CF6]/50 font-semibold'
                      : 'bg-[#090D16] text-[#94A3B8] border-[#24324A] hover:border-[#334155]'
                  }`}
                >
                  {active ? '✓ ' : '+ '}
                  {skill}
                </button>
              );
            })}
          </div>
          <div className="flex gap-2">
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
              placeholder="Add custom skill (e.g., Solidity, Verilog, Figma)..."
              className="flex-1 bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2 text-sm text-[#F8FAFC] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => addCustomTag('skills', customSkillInput, () => setCustomSkillInput(''))}
              className="px-4 py-2 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Skill
            </button>
          </div>
          {draft.skills.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {draft.skills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center gap-1.5 text-xs bg-[#161F33] text-[#F8FAFC] border border-[#24324A] px-2.5 py-1 rounded-lg"
                >
                  {skill}
                  <button
                    type="button"
                    onClick={() =>
                      handleFieldChange(
                        'skills',
                        draft.skills.filter((s) => s !== skill)
                      )
                    }
                    aria-label={`Remove ${skill}`}
                    className="text-[#94A3B8] hover:text-[#F87171]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Programming Languages & Tools */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-[#1E293B]">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
              Programming Languages <span className="text-[#64748B] font-normal">(Optional)</span>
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
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                      active
                        ? 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/40 font-semibold'
                        : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                    }`}
                  >
                    {lang}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
              Tools, Frameworks & Cloud <span className="text-[#64748B] font-normal">(Optional)</span>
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
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                      active
                        ? 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/40 font-semibold'
                        : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-[#1E293B]">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
              Non-Technical & Professional Skills <span className="text-[#64748B] font-normal">(Optional)</span>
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
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                      active
                        ? 'bg-[#8B5CF6]/15 text-[#C4B5FD] border-[#8B5CF6]/40 font-semibold'
                        : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                    }`}
                  >
                    {skill}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
              Technical / Domain Areas of Interest <span className="text-[#64748B] font-normal">(Optional)</span>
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
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                      active
                        ? 'bg-[#8B5CF6]/15 text-[#C4B5FD] border-[#8B5CF6]/40 font-semibold'
                        : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                    }`}
                  >
                    {area}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Explicitly Separated: Skills User Wants to Learn */}
        <div className="pt-4 border-t border-[#1E293B] bg-[#090D16]/60 rounded-xl p-4 border">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
              Skills You Want to Learn Next (Growth Goals, Not Counted as Current Skills)
            </label>
            <span className="text-[11px] text-[#64748B]">Kept separate from eligibility skill checks</span>
          </div>
          <p className="text-xs text-[#A7B4CC] mb-3">
            Helps surface fellowships, student training programs, and beginner-friendly open-source cohorts without overstating your current skills.
          </p>
          <div className="flex flex-wrap gap-2 mb-3">
            {POPULAR_SKILLS_TO_LEARN.map((item) => {
              const active = (draft.skillsToLearn || []).includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() =>
                    handleFieldChange('skillsToLearn', toggleItem(draft.skillsToLearn || [], item))
                  }
                  className={`text-xs px-3 py-1 rounded-lg border transition-all ${
                    active
                      ? 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/40 font-semibold'
                      : 'bg-[#0F1626] text-[#94A3B8] border-[#24324A]'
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
              placeholder="Add a skill or topic you want to learn..."
              className="flex-1 bg-[#0F1626] border border-[#24324A] focus:border-[#22D3EE] rounded-xl px-3.5 py-2 text-sm text-[#F8FAFC] focus:outline-none"
            />
            <button
              type="button"
              onClick={() =>
                addCustomTag('skillsToLearn', customSkillToLearnInput, () => setCustomSkillToLearnInput(''))
              }
              className="px-3.5 py-2 rounded-xl bg-[#161F33] border border-[#24324A] text-xs font-semibold text-[#F8FAFC]"
            >
              Add Goal
            </button>
          </div>
        </div>

        {/* Experience, Exams & Public Proof Links */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-[#1E293B]">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Prior Full-Time / Formal Experience (Months)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              value={draft.experienceMonths}
              onChange={(e) => handleFieldChange('experienceMonths', Number(e.target.value))}
              aria-label="Experience Months"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm font-mono text-[#F8FAFC] focus:outline-none"
            />
            {validationErrors.experienceMonths && (
              <p className="text-xs text-[#F87171] mt-1">{validationErrors.experienceMonths}</p>
            )}
          </div>

          <div className="md:col-span-2 pt-3 border-t border-[#1E293B]">
            <ExamPassportEditor
              qualifiedExams={draft.qualifiedExams}
              examQualifications={draft.examQualifications}
              onChange={handleExamQualificationsChange}
              validationErrors={validationErrors}
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Internship, Open-Source or Project Experience Summary <span className="text-[#64748B] font-normal">(Optional)</span>
            </label>
            <textarea
              rows={2}
              value={draft.experienceSummary || ''}
              onChange={(e) => handleFieldChange('experienceSummary', e.target.value)}
              placeholder="Briefly note any internships, research projects, or open-source contributions..."
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2 text-sm text-[#F8FAFC] focus:outline-none"
            />
          </div>
        </div>

        {/* Optional Portfolio / GitHub / LinkedIn URLs */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-[#1E293B]">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              GitHub Profile URL <span className="text-[#64748B] font-normal">(Optional)</span>
            </label>
            <input
              type="url"
              value={draft.githubUrl || ''}
              onChange={(e) => handleFieldChange('githubUrl', e.target.value)}
              placeholder="https://github.com/username"
              aria-label="GitHub URL"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2 text-sm text-[#F8FAFC] focus:outline-none"
            />
            {validationErrors.githubUrl && (
              <p className="text-xs text-[#F87171] mt-1">{validationErrors.githubUrl}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Projects / Portfolio URL <span className="text-[#64748B] font-normal">(Optional)</span>
            </label>
            <input
              type="url"
              value={draft.portfolioUrl || ''}
              onChange={(e) => handleFieldChange('portfolioUrl', e.target.value)}
              placeholder="https://yourportfolio.dev"
              aria-label="Portfolio URL"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2 text-sm text-[#F8FAFC] focus:outline-none"
            />
            {validationErrors.portfolioUrl && (
              <p className="text-xs text-[#F87171] mt-1">{validationErrors.portfolioUrl}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              LinkedIn URL <span className="text-[#64748B] font-normal">(Optional)</span>
            </label>
            <input
              type="url"
              value={draft.linkedInUrl || ''}
              onChange={(e) => handleFieldChange('linkedInUrl', e.target.value)}
              placeholder="https://linkedin.com/in/username"
              aria-label="LinkedIn URL"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2 text-sm text-[#F8FAFC] focus:outline-none"
            />
            {validationErrors.linkedInUrl && (
              <p className="text-xs text-[#F87171] mt-1">{validationErrors.linkedInUrl}</p>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderGoalsForm = () => {
    return (
      <div className="space-y-6" data-testid="passport-form-goals">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
            What Opportunity Types Are You Looking For? <span className="text-[#8B5CF6]">*</span>
          </label>
          <p className="text-xs text-[#A7B4CC] mb-3">
            Select all opportunity tracks you want EligibleIQ to prioritize in your radar.
          </p>
          <div className="flex flex-wrap gap-2">
            {OPPORTUNITY_TYPES_OF_INTEREST_OPTIONS.map((type) => {
              const active = (draft.opportunityTypesOfInterest || []).includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() =>
                    handleFieldChange(
                      'opportunityTypesOfInterest',
                      toggleItem(draft.opportunityTypesOfInterest || [], type)
                    )
                  }
                  className={`text-xs px-3 py-1.5 rounded-lg border transition-all ${
                    active
                      ? 'bg-[#8B5CF6]/20 text-[#C4B5FD] border-[#8B5CF6]/50 font-semibold'
                      : 'bg-[#090D16] text-[#94A3B8] border-[#24324A] hover:border-[#334155]'
                  }`}
                >
                  {active ? '✓ ' : '+ '}
                  {type}
                </button>
              );
            })}
          </div>
        </div>

        {/* Catalog Categories */}
        <div className="pt-4 border-t border-[#1E293B]">
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
            Preferred Catalog Categories
          </label>
          <div className="flex flex-wrap gap-2">
            {OPPORTUNITY_CATEGORIES.map((cat) => {
              const active = draft.interests.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleFieldChange('interests', toggleItem(draft.interests, cat))}
                  className={`text-xs px-3 py-1.5 rounded-lg border transition-all ${
                    active
                      ? 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/40 font-semibold'
                      : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                  }`}
                >
                  {active ? '✓ ' : ''}
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Preferred Roles & Industries */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-[#1E293B]">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
              Preferred Roles <span className="text-[#64748B] font-normal">(Optional)</span>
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
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                      active
                        ? 'bg-[#8B5CF6]/15 text-[#C4B5FD] border-[#8B5CF6]/40 font-semibold'
                        : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                    }`}
                  >
                    {role}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
              Preferred Industries / Domains <span className="text-[#64748B] font-normal">(Optional)</span>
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
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                      active
                        ? 'bg-[#8B5CF6]/15 text-[#C4B5FD] border-[#8B5CF6]/40 font-semibold'
                        : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                    }`}
                  >
                    {ind}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Career Goal Statement */}
        <div className="pt-4 border-t border-[#1E293B]">
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
            Short-Term Career Goal <span className="text-[#64748B] font-normal">(Optional)</span>
          </label>
          <input
            type="text"
            value={draft.careerGoals || ''}
            onChange={(e) => handleFieldChange('careerGoals', e.target.value)}
            placeholder="e.g., Land a summer product engineering internship or open-source fellowship in 2027"
            className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
          />
        </div>
      </div>
    );
  };

  const renderPreferencesForm = () => {
    const workModes: WorkMode[] = ['Remote', 'Hybrid', 'On-site'];

    return (
      <div className="space-y-6" data-testid="passport-form-preferences">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
              Preferred Work / Participation Modes <span className="text-[#8B5CF6]">*</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {workModes.map((wm) => {
                const active = draft.preferredWorkModes.includes(wm);
                return (
                  <button
                    key={wm}
                    type="button"
                    onClick={() =>
                      handleFieldChange('preferredWorkModes', toggleItem(draft.preferredWorkModes, wm))
                    }
                    className={`text-xs px-3.5 py-2 rounded-xl border transition-all ${
                      active
                        ? 'bg-[#8B5CF6]/20 text-[#C4B5FD] border-[#8B5CF6]/50 font-semibold'
                        : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {wm}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
              Willingness to Relocate
            </label>
            <select
              value={draft.willingToRelocate || 'Yes, open to relocate'}
              onChange={(e) =>
                handleFieldChange(
                  'willingToRelocate',
                  e.target.value as StudentProfile['willingToRelocate']
                )
              }
              aria-label="Willingness to Relocate"
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            >
              <option value="Yes, open to relocate">Yes, open to relocate</option>
              <option value="Prefer home city / remote">Prefer home city / remote</option>
              <option value="Flexible for funded roles">Flexible for funded roles</option>
              <option value="Not specified">Not specified</option>
            </select>
          </div>
        </div>

        {/* Preferred Locations */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-2">
            Preferred Locations Across India
          </label>
          <div className="flex flex-wrap gap-2">
            {INDIAN_LOCATION_OPTIONS.map((loc) => {
              const active = draft.preferredLocations.includes(loc);
              return (
                <button
                  key={loc}
                  type="button"
                  onClick={() =>
                    handleFieldChange('preferredLocations', toggleItem(draft.preferredLocations, loc))
                  }
                  className={`text-xs px-3 py-1.5 rounded-lg border transition-all ${
                    active
                      ? 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/40 font-semibold'
                      : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                  }`}
                >
                  {active ? '✓ ' : '+ '}
                  {loc}
                </button>
              );
            })}
          </div>
        </div>

        {/* Deadline Alert & Reminder Cadence */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-[#1E293B]">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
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
              className="w-full bg-[#090D16] border border-[#24324A] focus:border-[#8B5CF6] rounded-xl px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none"
            >
              <option value="Instant">Instant (Closing Soon + New Verified Matches)</option>
              <option value="Daily">Daily Morning Brief</option>
              <option value="Weekly">Weekly Digest</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#94A3B8] mb-1.5">
              Reminder Triggers
            </label>
            <div className="flex flex-wrap gap-1.5">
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
                    className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                      active
                        ? 'bg-[#8B5CF6]/20 text-[#C4B5FD] border-[#8B5CF6]/50 font-semibold'
                        : 'bg-[#090D16] text-[#94A3B8] border-[#24324A]'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {rem}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Optional Eligibility Details (Clearly marked optional, never inferred) */}
        <div className="pt-4 border-t border-[#1E293B] bg-[#090D16]/60 rounded-xl p-4 border">
          <div className="flex items-start gap-2.5 mb-3">
            <Lock className="w-4 h-4 text-[#22D3EE] shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                Optional Scholarship & Public-Sector Eligibility Context
              </h4>
              <p className="text-xs text-[#A7B4CC] mt-0.5">
                Completely optional. EligibleIQ never infers sensitive attributes. Any field left as{' '}
                <span className="font-mono text-[#F8FAFC]">&quot;Not provided&quot;</span> is simply marked for manual confirmation when an opportunity requires it, and does not lower your profile completion score.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">
                Citizenship / Residency (Optional)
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
                className="w-full bg-[#0F1626] border border-[#24324A] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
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
              <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">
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
                className="w-full bg-[#0F1626] border border-[#24324A] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="Not provided">Not provided</option>
                <option value="Under 18">Under 18</option>
                <option value="18–24 years">18–24 years</option>
                <option value="25–28 years">25–28 years</option>
                <option value="29+ years">29+ years</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">
                Women-in-STEM Track (Optional)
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
                className="w-full bg-[#0F1626] border border-[#24324A] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="Not provided">Not provided</option>
                <option value="Female / Women-in-STEM eligible">Female / Women-in-STEM eligible</option>
                <option value="All / General">All / General</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">
                Household Income Band (Optional)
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
                className="w-full bg-[#0F1626] border border-[#24324A] rounded-lg px-2.5 py-2 text-xs text-[#F8FAFC]"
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
    );
  };

  // ============================================================================
  // MODE 1: MULTI-STEP STUDENT ONBOARDING FLOW
  // ============================================================================
  if (mode === 'onboarding') {
    if (onboardingStage === 'intro') {
      return (
        <div
          className="eiq-onboarding-intro student-journey max-w-3xl mx-auto bg-[#0F1626] border border-[#1E293B] rounded-2xl p-6 sm:p-10 shadow-xl"
          data-testid="onboarding-intro-screen"
        >
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#C4B5FD] bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 px-3 py-1 rounded-lg mb-4">
            <ShieldCheck className="w-4 h-4" />
            <span>Eligibility Passport Setup</span>
          </div>

          <div className="eiq-onboarding-hero">
            <div><h1>Your future, <em>your way.</em></h1><p>Tell us what you study, what you know and where you want to go.</p></div>
            <svg viewBox="0 0 280 180" aria-hidden="true">
              <ellipse cx="145" cy="156" rx="100" ry="13" fill="#643cff" opacity=".15"/>
              <g transform="rotate(-9 115 95)"><rect x="48" y="22" width="110" height="130" rx="16" fill="#5030d5"/><rect x="42" y="15" width="110" height="130" rx="16" fill="#e8dfff"/><path d="M65 51L97 33L129 51L97 69Z" fill="#643cff"/><path d="M77 61V78Q97 89 117 78V61" fill="#7955ff"/><rect x="65" y="98" width="64" height="7" rx="3" fill="#7955ff"/><rect x="65" y="115" width="44" height="7" rx="3" fill="#a78bff"/></g>
              <g transform="rotate(12 190 96)"><rect x="150" y="47" width="90" height="106" rx="14" fill="#294ac6"/><rect x="144" y="40" width="90" height="106" rx="14" fill="#dcebff"/><path d="M176 74L163 87L176 100M202 74L215 87L202 100" stroke="#4263ff" strokeWidth="6" fill="none" strokeLinecap="round"/><rect x="163" y="119" width="52" height="7" rx="3" fill="#4263ff"/></g>
              <circle cx="220" cy="29" r="13" fill="#ffc857"/><path d="M215 29L219 33L226 25" fill="none" stroke="#18152c" strokeWidth="3" strokeLinecap="round"/>
            </svg>
          </div>
          <div className="eiq-onboarding-topics">
            <div><GraduationCap aria-hidden="true"/><strong>Education</strong><span>Degree &amp; graduation year</span></div>
            <div><Code2 aria-hidden="true"/><strong>Skills</strong><span>What you can do</span></div>
            <div><Compass aria-hidden="true"/><strong>Goals</strong><span>What you want to explore</span></div>
          </div>
          <p className="eiq-onboarding-note">Optional details can wait. Edit your Passport anytime or browse without completing it.</p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setOnboardingStage('education')}
              data-testid="start-passport-onboarding-btn"
              className="px-6 py-3 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-semibold inline-flex items-center gap-2 transition-all shadow-sm cursor-pointer"
            >
              <span>Build my Passport</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onExploreOpportunities}
              data-testid="explore-opportunities-first-btn"
              className="px-5 py-3 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-sm font-semibold text-[#F8FAFC] transition-all cursor-pointer"
            >
              Explore opportunities first
            </button>

            {profile.onboardingCompleted && (
              <button
                type="button"
                onClick={() => setMode('overview')}
                className="ml-auto text-xs font-semibold text-[#A7B4CC] hover:text-[#F8FAFC] underline underline-offset-4"
              >
                Back to Passport Overview
              </button>
            )}
          </div>
        </div>
      );
    }

    if (onboardingStage === 'complete') {
      return (
        <div
          className="student-journey max-w-3xl mx-auto bg-[#0F1626] border border-[#1E293B] rounded-2xl p-6 sm:p-10 shadow-xl"
          data-testid="onboarding-complete-screen"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/40 flex items-center justify-center mb-4">
            <CheckCircle2 className="w-6 h-6 text-[#C4B5FD]" />
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold font-display text-[#F8FAFC] tracking-tight">
            Your Eligibility Passport is ready.
          </h1>
          <p className="text-sm sm:text-base text-[#A7B4CC] mt-2 leading-relaxed">
            We evaluated <span className="font-mono font-semibold text-[#F8FAFC]">{opportunities.length}</span> verified opportunities against your updated Passport.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-6">
            <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
              <div className="text-xs text-[#94A3B8]">Likely eligible</div>
              <div className="text-2xl font-bold font-mono text-[#22D3EE] mt-1">
                {catalogImpact.likelyEligibleCount}
              </div>
            </div>
            <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
              <div className="text-xs text-[#94A3B8]">More info needed</div>
              <div className="text-2xl font-bold font-mono text-[#FBBF24] mt-1">
                {catalogImpact.moreInfoNeededCount}
              </div>
            </div>
            <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
              <div className="text-xs text-[#94A3B8]">Potential mismatch</div>
              <div className="text-2xl font-bold font-mono text-[#F87171] mt-1">
                {catalogImpact.potentialMismatchCount}
              </div>
            </div>
            <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
              <div className="text-xs text-[#94A3B8]">Passport completeness</div>
              <div className="text-2xl font-bold font-mono text-[#C4B5FD] mt-1">
                {completeness.overallPercentage}%
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onExploreOpportunities}
              data-testid="complete-explore-opportunities-btn"
              className="px-6 py-3 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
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
              className="px-5 py-3 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-sm font-semibold text-[#F8FAFC] transition-all cursor-pointer"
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
        <div className="bg-[#0F1626] border border-[#1E293B] rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <span className="text-xs font-mono uppercase tracking-wider text-[#C4B5FD]">
                Step {activeStepIndex + 1} of {ONBOARDING_STEPS_META.length}
              </span>
              <h2 className="text-lg font-bold font-display text-[#F8FAFC]">
                {activeStepMeta.title}
              </h2>
              <p className="text-xs text-[#A7B4CC] mt-0.5">{activeStepMeta.subtitle}</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-[11px] text-[#94A3B8]">Passport Completeness</div>
                <div className="text-sm font-mono font-bold text-[#C4B5FD]">
                  {completeness.overallPercentage}%
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMode('overview')}
                className="text-xs font-semibold text-[#A7B4CC] hover:text-[#F8FAFC] px-3 py-1.5 rounded-lg bg-[#161F33] border border-[#24324A]"
              >
                Passport Overview
              </button>
            </div>
          </div>

          <div className="eiq-onboarding-progress" role="progressbar" aria-label="Questionnaire step" aria-valuemin={1} aria-valuemax={ONBOARDING_STEPS_META.length} aria-valuenow={activeStepIndex+1}><span style={{width:((activeStepIndex+1)/ONBOARDING_STEPS_META.length*100)+'%'}}/></div>
          {/* Step Indicator Bar: Education -> Skills -> Goals -> Preferences -> Review */}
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
                  aria-current={isCurrent ? "step" : undefined}
                  data-testid={`onboarding-step-tab-${step.id}`}
                  className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                    isCurrent
                      ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-[#F8FAFC]'
                      : isCompleted
                      ? 'bg-[#090D16] border-[#8B5CF6]/45 text-[#A7B4CC]'
                      : 'bg-[#090D16] border-[#1E293B] text-[#64748B]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono mb-0.5">
                    <span>0{index + 1}</span>
                    {isCompleted && <CheckCircle2 className="w-3.5 h-3.5 text-[#22D3EE]" />}
                  </div>
                  <div className="text-xs font-semibold truncate">{step.shortLabel}</div>
                </button>
              );
            })}
          </nav>
        </div>

        {statusBanner && (
          <div
            className={`rounded-xl px-4 py-3 border text-xs font-medium flex items-center justify-between ${
              statusBanner.type === 'error'
                ? 'bg-[#F87171]/10 border-[#F87171]/40 text-[#F87171]'
                : 'bg-[#22D3EE]/10 border-[#22D3EE]/40 text-[#22D3EE]'
            }`}
          >
            <span>{statusBanner.message}</span>
            <button type="button" onClick={() => setStatusBanner(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active Step Body */}
        <div className="bg-[#0F1626] border border-[#1E293B] rounded-2xl p-6">
          {onboardingStage === 'education' && renderEducationForm()}
          {onboardingStage === 'skills' && renderSkillsForm()}
          {onboardingStage === 'goals' && renderGoalsForm()}
          {onboardingStage === 'preferences' && renderPreferencesForm()}

          {onboardingStage === 'review' && (
            <div className="space-y-5" data-testid="passport-onboarding-review">
              <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-[#C4B5FD]">
                    Passport Readiness Summary ({completeness.overallPercentage}%)
                  </div>
                  <p className="text-xs text-[#A7B4CC] mt-1">{completeness.calculationExplanation}</p>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono">
                  <span className="px-2.5 py-1 rounded-lg bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30">
                    {catalogImpact.likelyEligibleCount} Likely Eligible
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FBBF24]/15 text-[#FBBF24] border border-[#FBBF24]/30">
                    {catalogImpact.moreInfoNeededCount} More Info Needed
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Education Review Card */}
                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                      1. Education
                    </span>
                    <button
                      type="button"
                      onClick={() => setOnboardingStage('education')}
                      className="text-xs font-semibold text-[#C4B5FD] hover:underline inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                  </div>
                  <dl className="space-y-1 text-xs text-[#A7B4CC]">
                    <div>
                      <span className="text-[#64748B]">Status:</span> {draft.educationStatus} (
                      {draft.academicStage})
                    </div>
                    <div>
                      <span className="text-[#64748B]">Degree &amp; Stream:</span> {draft.degree} ·{' '}
                      {draft.branch || 'Not specified'}
                    </div>
                    <div>
                      <span className="text-[#64748B]">Institution:</span>{' '}
                      {draft.institution || 'Not provided'}
                    </div>
                    <div>
                      <span className="text-[#64748B]">Graduation Year:</span>{' '}
                      <span className="font-mono text-[#F8FAFC]">{draft.graduationYear}</span>
                    </div>
                    <div>
                      <span className="text-[#64748B]">Academic Score:</span>{' '}
                      {draft.academicScore
                        ? `${draft.academicScore} (${draft.academicScoreType})`
                        : 'Optional, not provided'}
                    </div>
                  </dl>
                </div>

                {/* Skills Review Card */}
                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                      2. Skills & Experience
                    </span>
                    <button
                      type="button"
                      onClick={() => setOnboardingStage('skills')}
                      className="text-xs font-semibold text-[#C4B5FD] hover:underline inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                  </div>
                  <div className="space-y-1.5 text-xs text-[#A7B4CC]">
                    <div>
                      <span className="text-[#64748B]">Current Skills ({draft.skills.length}):</span>{' '}
                      {draft.skills.length > 0 ? draft.skills.join(', ') : 'None added yet'}
                    </div>
                    <div>
                      <span className="text-[#64748B]">Skills to Learn:</span>{' '}
                      {(draft.skillsToLearn || []).length > 0
                        ? draft.skillsToLearn?.join(', ')
                        : 'Optional, none listed'}
                    </div>
                    <div>
                      <span className="text-[#64748B]">Experience:</span> {draft.experienceMonths}{' '}
                      months
                    </div>
                    <div>
                      <span className="text-[#64748B]">Exam Passport (self-reported):</span>{' '}
                      {(draft.examQualifications || []).length > 0
                        ? (draft.examQualifications || [])
                            .map((rec) =>
                              [rec.exam, rec.paper, rec.score, rec.year]
                                .filter(Boolean)
                                .join(' · ')
                            )
                            .join(' | ')
                        : 'Optional, none listed'}
                    </div>
                  </div>
                </div>

                {/* Goals Review Card */}
                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                      3. Goals &amp; Interests
                    </span>
                    <button
                      type="button"
                      onClick={() => setOnboardingStage('goals')}
                      className="text-xs font-semibold text-[#C4B5FD] hover:underline inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                  </div>
                  <div className="space-y-1.5 text-xs text-[#A7B4CC]">
                    <div>
                      <span className="text-[#64748B]">Opportunity Types:</span>{' '}
                      {(draft.opportunityTypesOfInterest || []).join(', ') || 'None selected'}
                    </div>
                    <div>
                      <span className="text-[#64748B]">Preferred Roles:</span>{' '}
                      {(draft.preferredRoles || []).join(', ') || 'Optional, open'}
                    </div>
                  </div>
                </div>

                {/* Preferences Review Card */}
                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                      4. Preferences & Alerts
                    </span>
                    <button
                      type="button"
                      onClick={() => setOnboardingStage('preferences')}
                      className="text-xs font-semibold text-[#C4B5FD] hover:underline inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                  </div>
                  <div className="space-y-1.5 text-xs text-[#A7B4CC]">
                    <div>
                      <span className="text-[#64748B]">Work Modes:</span>{' '}
                      {draft.preferredWorkModes.join(', ') || 'None selected'}
                    </div>
                    <div>
                      <span className="text-[#64748B]">Locations:</span>{' '}
                      {draft.preferredLocations.join(', ') || 'Pan-India'}
                    </div>
                    <div>
                      <span className="text-[#64748B]">Digest Frequency:</span>{' '}
                      {draft.digestFrequency}
                    </div>
                  </div>
                </div>
              </div>

              {!isAuthenticated && (
                <div className="bg-[#161F33] border border-[#24324A] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#A7B4CC]">
                    <span className="font-semibold text-[#F8FAFC]">Guest Session Protection:</span>{' '}
                    Your Passport will save immediately on this browser. Sign in anytime to sync across devices.
                  </div>
                  {onOpenSignIn && (
                    <button
                      type="button"
                      onClick={onOpenSignIn}
                      className="text-xs font-semibold text-[#C4B5FD] hover:underline"
                    >
                      Sign in / Create account
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Wizard Footer Actions */}
          <div className="mt-6 pt-5 border-t border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleStepBack(onboardingStage)}
              className="px-4 py-2.5 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Previous Step</span>
            </button>

            <div className="flex items-center gap-3">
              {onboardingStage !== 'review' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setOnboardingStage('review')}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#A7B4CC] hover:text-[#F8FAFC]"
                  >
                    Skip to Review
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepNext(onboardingStage)}
                    data-testid="onboarding-next-step-btn"
                    className="px-5 py-2.5 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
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
                  className="px-6 py-2.5 rounded-xl bg-[#5835dc] hover:bg-[#4827c4] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isSavingProfile ? 'Saving Passport...' : 'Complete & Save Passport'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 2: ELIGIBILITY PASSPORT OVERVIEW & INDEPENDENT SECTION EDITING
  // ============================================================================
  return (
    <div className="student-journey space-y-5" data-testid="eligibility-passport-overview">
      {/* Top Passport Overview Header */}
      <div className="student-page-heading">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#1E293B]">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#C4B5FD] mb-1.5">
              <ShieldCheck className="w-4 h-4 text-[#8B5CF6]" />
              <span>Your opportunity profile</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold font-display text-[#F8FAFC]">
              Eligibility Passport
            </h1>
            <p className="text-xs sm:text-sm text-[#A7B4CC] mt-1 max-w-2xl">
              Keep your education, skills and preferences up to date for more useful eligibility checks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMode('onboarding');
                setOnboardingStage('intro');
              }}
              data-testid="launch-guided-onboarding-btn"
              className="px-4 py-2.5 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#C4B5FD]" />
              <span>Guided setup</span>
            </button>

            <button
              type="button"
              onClick={onExploreOpportunities}
              className="px-4 py-2.5 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Explore matches</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Completion Bar + 4-State Live Eligibility Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-5 items-center">
          <div className="lg:col-span-5 bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold uppercase tracking-wider text-[#F8FAFC]">
                Profile Completeness
              </span>
              <span
                className="text-base font-mono font-bold text-[#C4B5FD]"
                data-testid="passport-completion-percentage"
              >
                {completeness.overallPercentage}%
              </span>
            </div>
            <div className="w-full h-2 bg-[#161F33] rounded-full overflow-hidden mb-2">
              <div
                className="h-full bg-gradient-to-r from-[#7148FF] to-[#A78BFF] transition-all duration-300"
                style={{ width: `${completeness.overallPercentage}%` }}
              />
            </div>
            <p className="text-[11px] text-[#A7B4CC] leading-relaxed">{completeness.calculationExplanation}</p>
            <div className="flex items-center gap-2 text-[11px] text-[#64748B] mt-2 font-mono">
              <Clock className="w-3 h-3" />
              <span>
                Last updated:{' '}
                {profile.lastUpdatedAt
                  ? new Date(profile.lastUpdatedAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : 'Active session'}
              </span>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-[#22D3EE]">Likely eligible</div>
              <div className="text-2xl font-bold font-mono text-[#F8FAFC] mt-1">
                {catalogImpact.likelyEligibleCount}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">All stated checks pass</div>
            </div>

            <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-[#FBBF24]">More info needed</div>
              <div className="text-2xl font-bold font-mono text-[#F8FAFC] mt-1">
                {catalogImpact.moreInfoNeededCount}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">Confirm score/skills</div>
            </div>

            <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-[#F87171]">Potential mismatch</div>
              <div className="text-2xl font-bold font-mono text-[#F8FAFC] mt-1">
                {catalogImpact.potentialMismatchCount}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">Batch/degree mismatch</div>
            </div>

            <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
              <div className="text-[11px] font-semibold text-[#94A3B8]">Not evaluated</div>
              <div className="text-2xl font-bold font-mono text-[#F8FAFC] mt-1">
                {catalogImpact.notEvaluatedCount}
              </div>
              <div className="text-[11px] text-[#64748B] mt-0.5">Missing core education</div>
            </div>
          </div>
        </div>
      </div>

      {/* Status Banner */}
      {statusBanner && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs font-medium flex items-center justify-between ${
            statusBanner.type === 'error'
              ? 'bg-[#F87171]/10 border-[#F87171]/40 text-[#F87171]'
              : 'bg-[#22D3EE]/10 border-[#22D3EE]/40 text-[#22D3EE]'
          }`}
          data-testid="passport-status-banner"
        >
          <span>{statusBanner.message}</span>
          <button type="button" onClick={() => setStatusBanner(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Unsaved Changes Protection Banner */}
      {pendingCancelConfirm && (
        <div
          className="bg-[#FBBF24]/10 border border-[#FBBF24]/40 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
          data-testid="unsaved-changes-guard"
        >
          <div className="flex items-center gap-2 text-xs text-[#FBBF24]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              You have unsaved changes in this section. Do you want to discard your edits?
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPendingCancelConfirm(null)}
              className="px-3 py-1.5 rounded-lg bg-[#161F33] text-xs font-semibold text-[#F8FAFC]"
            >
              Keep Editing
            </button>
            <button
              type="button"
              onClick={confirmDiscardChanges}
              className="px-3 py-1.5 rounded-lg bg-[#F87171]/20 border border-[#F87171]/40 text-xs font-semibold text-[#F87171]"
            >
              Discard Unsaved Changes
            </button>
          </div>
        </div>
      )}

      {/* Missing Optional Information That Could Improve Matching */}
      {completeness.missingRecommendations.length > 0 && (
        <div
          className="bg-[#0F1626] border border-[#1E293B] rounded-2xl p-5"
          data-testid="missing-optional-suggestions"
        >
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#22D3EE] mb-3">
            <Info className="w-4 h-4" />
            <span>Optional Additions That Can Improve Eligibility Matching</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {completeness.missingRecommendations.slice(0, 3).map((item) => (
              <div
                key={item.id}
                className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5 flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-semibold text-[#F8FAFC]">{item.fieldLabel}</div>
                  <p className="text-[11px] text-[#A7B4CC] mt-1 leading-relaxed">{item.whyItHelps}</p>
                </div>
                <button
                  type="button"
                  onClick={() => requestStartEditSection(item.sectionId)}
                  className="self-start text-xs font-semibold text-[#C4B5FD] hover:underline inline-flex items-center gap-1 mt-1"
                >
                  <span>Add in {item.sectionId}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4 Independent Editable Section Cards */}
      <div className="space-y-5">
        {/* SECTION 1: EDUCATION SUMMARY */}
        <section
          className="bg-[#0F1626] border border-[#1E293B] rounded-2xl p-6"
          data-testid="passport-section-education"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1E293B]">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center">
                <GraduationCap className="w-5 h-5 text-[#C4B5FD]" />
              </div>
              <div>
                <h2 className="text-base font-bold font-display text-[#F8FAFC]">
                  1. Education Summary
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Used for degree, specialization, academic year, graduation batch, and cutoff checks.
                </p>
              </div>
            </div>

            {editingSection !== 'education' ? (
              <button
                type="button"
                onClick={() => requestStartEditSection('education')}
                data-testid="edit-section-education-btn"
                className="px-3.5 py-2 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#C4B5FD]" />
                <span>Edit Education</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => requestCancelSection('education')}
                  className="px-3.5 py-2 rounded-xl bg-[#161F33] border border-[#24324A] text-xs font-semibold text-[#A7B4CC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingProfile}
                  onClick={() => handleSaveSection('education')}
                  data-testid="save-section-education-btn"
                  className="px-4 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold"
                >
                  {isSavingProfile ? 'Saving...' : 'Save Education'}
                </button>
              </div>
            )}
          </div>

          <div className="pt-5">
            {editingSection === 'education' ? (
              renderEducationForm()
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono">
                    Status & Academic Stage
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC] mt-1">
                    {normalizedProfile.educationStatus} • {normalizedProfile.academicStage}
                  </div>
                </div>

                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono">
                    Qualification & Stream
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC] mt-1">
                    {normalizedProfile.degree} · {normalizedProfile.branch || 'Not specified'}
                  </div>
                </div>

                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono">
                    Institution & Batch
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC] mt-1">
                    {normalizedProfile.institution || 'Institution not listed'} (Class of{' '}
                    <span className="font-mono">{normalizedProfile.graduationYear}</span>)
                  </div>
                </div>

                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono">
                    Academic Score (Optional)
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC] mt-1">
                    {normalizedProfile.academicScore
                      ? `${normalizedProfile.academicScore} (${normalizedProfile.academicScoreType})`
                      : 'Not provided (Optional)'}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* SECTION 2: SKILLS & EXPERIENCE */}
        <section
          className="bg-[#0F1626] border border-[#1E293B] rounded-2xl p-6"
          data-testid="passport-section-skills"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1E293B]">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#22D3EE]/15 border border-[#22D3EE]/30 flex items-center justify-center">
                <Code2 className="w-5 h-5 text-[#22D3EE]" />
              </div>
              <div>
                <h2 className="text-base font-bold font-display text-[#F8FAFC]">
                  2. Skills & Experience
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Current technical skills, tools, growth skills to learn, and optional portfolio links.
                </p>
              </div>
            </div>

            {editingSection !== 'skills' ? (
              <button
                type="button"
                onClick={() => requestStartEditSection('skills')}
                data-testid="edit-section-skills-btn"
                className="px-3.5 py-2 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#22D3EE]" />
                <span>Edit Skills</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => requestCancelSection('skills')}
                  className="px-3.5 py-2 rounded-xl bg-[#161F33] border border-[#24324A] text-xs font-semibold text-[#A7B4CC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingProfile}
                  onClick={() => handleSaveSection('skills')}
                  data-testid="save-section-skills-btn"
                  className="px-4 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold"
                >
                  {isSavingProfile ? 'Saving...' : 'Save Skills'}
                </button>
              </div>
            )}
          </div>

          <div className="pt-5">
            {editingSection === 'skills' ? (
              renderSkillsForm()
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                    <div className="text-[11px] text-[#64748B] uppercase font-mono mb-2">
                      Verified Skills You Have ({normalizedProfile.skills.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {normalizedProfile.skills.length > 0 ? (
                        normalizedProfile.skills.map((skill) => (
                          <span
                            key={skill}
                            className="text-xs px-2.5 py-1 rounded-lg bg-[#8B5CF6]/15 text-[#C4B5FD] border border-[#8B5CF6]/30 font-medium"
                          >
                            {skill}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-[#94A3B8]">No current skills listed yet</span>
                      )}
                    </div>
                  </div>

                  <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                    <div className="text-[11px] text-[#22D3EE] uppercase font-mono mb-2">
                      Skills You Want to Learn Next (Growth Goals)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(normalizedProfile.skillsToLearn || []).length > 0 ? (
                        normalizedProfile.skillsToLearn?.map((skill) => (
                          <span
                            key={skill}
                            className="text-xs px-2.5 py-1 rounded-lg bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30 font-medium"
                          >
                            {skill}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-[#94A3B8]">
                          No learning goals added yet (Optional)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                    <div className="text-[11px] text-[#64748B] uppercase font-mono">
                      Prior Experience
                    </div>
                    <div className="text-sm font-semibold text-[#F8FAFC] mt-1">
                      {normalizedProfile.experienceMonths} months formal experience
                    </div>
                  </div>

                  <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                    <div className="text-[11px] text-[#64748B] uppercase font-mono">
                      Portfolio & Proof Links
                    </div>
                    <div className="text-xs text-[#A7B4CC] mt-1 space-x-2">
                      {normalizedProfile.githubUrl && <span className="text-[#22D3EE]">GitHub ✓</span>}
                      {normalizedProfile.portfolioUrl && (
                        <span className="text-[#22D3EE]">Portfolio ✓</span>
                      )}
                      {normalizedProfile.linkedInUrl && (
                        <span className="text-[#22D3EE]">LinkedIn ✓</span>
                      )}
                      {!normalizedProfile.githubUrl &&
                        !normalizedProfile.portfolioUrl &&
                        !normalizedProfile.linkedInUrl && <span>Optional, not provided</span>}
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <ExamPassportOverview
                    examQualifications={normalizedProfile.examQualifications}
                    qualifiedExams={normalizedProfile.qualifiedExams}
                    opportunities={opportunities}
                    onManageExams={() => requestStartEditSection('skills')}
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* SECTION 3: CAREER INTERESTS & GOALS */}
        <section
          className="bg-[#0F1626] border border-[#1E293B] rounded-2xl p-6"
          data-testid="passport-section-goals"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1E293B]">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#8B5CF6]/15 border border-[#8B5CF6]/30 flex items-center justify-center">
                <Compass className="w-5 h-5 text-[#C4B5FD]" />
              </div>
              <div>
                <h2 className="text-base font-bold font-display text-[#F8FAFC]">
                  3. Career Interests &amp; Goals
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Target opportunity tracks, preferred roles, domains, and career focus.
                </p>
              </div>
            </div>

            {editingSection !== 'goals' ? (
              <button
                type="button"
                onClick={() => requestStartEditSection('goals')}
                data-testid="edit-section-goals-btn"
                className="px-3.5 py-2 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#C4B5FD]" />
                <span>Edit Goals</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => requestCancelSection('goals')}
                  className="px-3.5 py-2 rounded-xl bg-[#161F33] border border-[#24324A] text-xs font-semibold text-[#A7B4CC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingProfile}
                  onClick={() => handleSaveSection('goals')}
                  data-testid="save-section-goals-btn"
                  className="px-4 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold"
                >
                  {isSavingProfile ? 'Saving...' : 'Save Goals'}
                </button>
              </div>
            )}
          </div>

          <div className="pt-5">
            {editingSection === 'goals' ? (
              renderGoalsForm()
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono mb-2">
                    Target Opportunity Tracks
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(normalizedProfile.opportunityTypesOfInterest || []).map((t) => (
                      <span
                        key={t}
                        className="text-xs px-2.5 py-1 rounded-lg bg-[#161F33] text-[#F8FAFC] border border-[#24324A]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono mb-2">
                    Catalog Categories
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {normalizedProfile.interests.map((cat) => (
                      <span
                        key={cat}
                        className="text-xs px-2.5 py-1 rounded-lg bg-[#22D3EE]/15 text-[#22D3EE] border border-[#22D3EE]/30"
                      >
                        {cat}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-4">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono mb-2">
                    Preferred Roles & Focus
                  </div>
                  <div className="text-xs text-[#A7B4CC]">
                    {(normalizedProfile.preferredRoles || []).length > 0
                      ? normalizedProfile.preferredRoles?.join(', ')
                      : 'Open to all matching STEM & fresher roles'}
                  </div>
                  {normalizedProfile.careerGoals && (
                    <p className="text-xs text-[#F8FAFC] mt-2 italic">
                      &ldquo;{normalizedProfile.careerGoals}&rdquo;
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* SECTION 4: OPPORTUNITY PREFERENCES & ELIGIBILITY DETAILS */}
        <section
          className="bg-[#0F1626] border border-[#1E293B] rounded-2xl p-6"
          data-testid="passport-section-preferences"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1E293B]">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FBBF24]/15 border border-[#FBBF24]/30 flex items-center justify-center">
                <SlidersHorizontal className="w-5 h-5 text-[#FBBF24]" />
              </div>
              <div>
                <h2 className="text-base font-bold font-display text-[#F8FAFC]">
                  4. Opportunity Preferences & Optional Eligibility Details
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Preferred locations, work modes, deadline alert cadence, and optional scholarship context.
                </p>
              </div>
            </div>

            {editingSection !== 'preferences' ? (
              <button
                type="button"
                onClick={() => requestStartEditSection('preferences')}
                data-testid="edit-section-preferences-btn"
                className="px-3.5 py-2 rounded-xl bg-[#161F33] hover:bg-[#1E293B] border border-[#24324A] text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#FBBF24]" />
                <span>Edit Preferences</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => requestCancelSection('preferences')}
                  className="px-3.5 py-2 rounded-xl bg-[#161F33] border border-[#24324A] text-xs font-semibold text-[#A7B4CC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSavingProfile}
                  onClick={() => handleSaveSection('preferences')}
                  data-testid="save-section-preferences-btn"
                  className="px-4 py-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold"
                >
                  {isSavingProfile ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            )}
          </div>

          <div className="pt-5">
            {editingSection === 'preferences' ? (
              renderPreferencesForm()
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono">
                    Work Modes & Relocation
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC] mt-1">
                    {normalizedProfile.preferredWorkModes.join(', ') || 'Any mode'}
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5">
                    {normalizedProfile.willingToRelocate}
                  </div>
                </div>

                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono">
                    Preferred Locations
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC] mt-1">
                    {normalizedProfile.preferredLocations.join(', ') || 'Pan-India / Remote'}
                  </div>
                </div>

                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono">
                    Deadline Alert Cadence
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC] mt-1">
                    {normalizedProfile.digestFrequency} Digest
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5">
                    Quiet hours: {normalizedProfile.quietHours}
                  </div>
                </div>

                <div className="bg-[#090D16] border border-[#1E293B] rounded-xl p-3.5">
                  <div className="text-[11px] text-[#64748B] uppercase font-mono">
                    Optional Eligibility Details
                  </div>
                  <div className="text-xs text-[#A7B4CC] mt-1 space-y-0.5">
                    <div>Citizenship: {normalizedProfile.nationalityEligibility}</div>
                    <div>Income Band: {normalizedProfile.incomeBracketEligibility}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
