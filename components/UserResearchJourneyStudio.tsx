'use client';

import React, { useState, useMemo } from 'react';
import {
  Users,
  Compass,
  ListChecks,
  Route,
  Sparkles,
  Layers,
  ShieldAlert,
  FlaskConical,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Filter,
  Lock,
  Smartphone,
  Eye,
  Info,
} from 'lucide-react';
import {
  USER_PERSONAS,
  PERSONA_MVP_HIERARCHY_SUMMARY,
  JOBS_TO_BE_DONE_LIST,
  PersonaCode,
  UserPersona,
} from '@/lib/user-personas-data';
import {
  CAPABILITY_AREAS,
  USER_STORY_BACKLOG,
  USER_STORY_MAP,
  CapabilityAreaCode,
  StoryPriority,
} from '@/lib/user-stories-data';
import {
  END_TO_END_USER_JOURNEYS,
  CORE_STATES_AND_EDGE_CASES,
} from '@/lib/user-journeys-data';
import {
  INFORMATION_DISCLOSURE_HIERARCHY,
  ONBOARDING_APPROACH_COMPARISON,
  ONBOARDING_FIELD_SPECIFICATION,
  FIRST_60_SECONDS_BLUEPRINT,
  ACCESSIBILITY_AND_LOW_BANDWIDTH_SPECS,
  RESEARCH_VALIDATION_PLAN,
} from '@/lib/onboarding-flow-data';

type ResearchStudioTab =
  | 'personas'
  | 'jtbd'
  | 'stories'
  | 'journeys'
  | 'onboarding'
  | 'storymap'
  | 'edgecases'
  | 'validation';

interface UserResearchJourneyStudioProps {
  activeBrandName: string;
  onApplyPersonaPreset?: (preset: UserPersona['livePassportPreset'], personaTitle: string) => void;
}

export default function UserResearchJourneyStudio({
  activeBrandName,
  onApplyPersonaPreset,
}: UserResearchJourneyStudioProps) {
  const [activeSubTab, setActiveSubTab] = useState<ResearchStudioTab>('personas');

  // Module A: Persona Explorer state
  const [selectedPersonaCode, setSelectedPersonaCode] = useState<PersonaCode>('B');

  // Module B: JTBD filters
  const [jtbdPersonaFilter, setJtbdPersonaFilter] = useState<'ALL' | PersonaCode>('ALL');
  const [jtbdCategoryFilter, setJtbdCategoryFilter] = useState<string>('ALL');

  // Module C: User Story Backlog filters & local priority overrides
  const [storyCapabilityFilter, setStoryCapabilityFilter] = useState<'ALL' | CapabilityAreaCode>('ALL');
  const [storyPersonaFilter, setStoryPersonaFilter] = useState<string>('ALL');
  const [storyPriorityFilter, setStoryPriorityFilter] = useState<'ALL' | StoryPriority>('ALL');
  const [storyMvpFilter, setStoryMvpFilter] = useState<'ALL' | 'MVP_ONLY' | 'POST_MVP'>('ALL');
  const [localStoryPriorityOverrides, setLocalStoryPriorityOverrides] = useState<
    Record<string, StoryPriority>
  >({});

  // Module D: Journey Map selector
  const [selectedJourneyId, setSelectedJourneyId] = useState<string>(
    END_TO_END_USER_JOURNEYS[1].id // Default Journey 2 (2nd-Year Student)
  );

  // Module E: Interactive Onboarding Simulator state (local preview vs live apply)
  const [simStage, setSimStage] = useState<UserPersona['livePassportPreset']['academicStage']>('Second Year');
  const [simBatch, setSimBatch] = useState<number>(2028);
  const [simDegree, setSimDegree] = useState<string>('B.Tech / B.E.');
  const [simExam, setSimExam] = useState<string>('None');

  // Module G: Edge Case filter
  const [edgeCaseCategoryFilter, setEdgeCaseCategoryFilter] = useState<string>('ALL');

  // Module H: Validation Plan status filter
  const [validationStatusFilter, setValidationStatusFilter] = useState<
    'ALL' | 'Planned (Awaiting Human Participants)' | 'Completed (Platform & Ecosystem Desk Audit)'
  >('ALL');

  const selectedPersona = useMemo(() => {
    return USER_PERSONAS.find((p) => p.code === selectedPersonaCode) || USER_PERSONAS[1];
  }, [selectedPersonaCode]);

  const filteredJtbd = useMemo(() => {
    return JOBS_TO_BE_DONE_LIST.filter((item) => {
      if (
        jtbdPersonaFilter !== 'ALL' &&
        item.personaCode !== 'ALL' &&
        item.personaCode !== jtbdPersonaFilter
      ) {
        return false;
      }
      if (jtbdCategoryFilter !== 'ALL' && item.jobCategory !== jtbdCategoryFilter) {
        return false;
      }
      return true;
    });
  }, [jtbdPersonaFilter, jtbdCategoryFilter]);

  const filteredStories = useMemo(() => {
    return USER_STORY_BACKLOG.map((s) => ({
      ...s,
      effectivePriority: localStoryPriorityOverrides[s.id] || s.priority,
    })).filter((story) => {
      if (storyCapabilityFilter !== 'ALL' && story.capabilityCode !== storyCapabilityFilter) {
        return false;
      }
      if (
        storyPersonaFilter !== 'ALL' &&
        story.personaCode !== 'ALL' &&
        story.personaCode !== storyPersonaFilter
      ) {
        return false;
      }
      if (storyPriorityFilter !== 'ALL' && story.effectivePriority !== storyPriorityFilter) {
        return false;
      }
      if (storyMvpFilter === 'MVP_ONLY' && !story.neededForMvp) return false;
      if (storyMvpFilter === 'POST_MVP' && story.neededForMvp) return false;
      return true;
    });
  }, [
    storyCapabilityFilter,
    storyPersonaFilter,
    storyPriorityFilter,
    storyMvpFilter,
    localStoryPriorityOverrides,
  ]);

  const selectedJourney = useMemo(() => {
    return (
      END_TO_END_USER_JOURNEYS.find((j) => j.id === selectedJourneyId) ||
      END_TO_END_USER_JOURNEYS[0]
    );
  }, [selectedJourneyId]);

  const filteredEdgeCases = useMemo(() => {
    return CORE_STATES_AND_EDGE_CASES.filter((ec) => {
      if (edgeCaseCategoryFilter !== 'ALL' && ec.category !== edgeCaseCategoryFilter) {
        return false;
      }
      return true;
    });
  }, [edgeCaseCategoryFilter]);

  const filteredValidationItems = useMemo(() => {
    return RESEARCH_VALIDATION_PLAN.filter((item) => {
      if (validationStatusFilter !== 'ALL' && item.researchStatus !== validationStatusFilter) {
        return false;
      }
      return true;
    });
  }, [validationStatusFilter]);

  const studioModules: {
    id: ResearchStudioTab;
    code: string;
    label: string;
    icon: React.ReactNode;
  }[] = [
    { id: 'personas', code: 'A', label: 'Persona Explorer (6)', icon: <Users className="w-4 h-4" /> },
    { id: 'jtbd', code: 'B', label: 'Jobs-to-Be-Done (8)', icon: <Compass className="w-4 h-4" /> },
    { id: 'stories', code: 'C', label: 'User Story Backlog', icon: <ListChecks className="w-4 h-4" /> },
    { id: 'journeys', code: 'D', label: '8 End-to-End Journeys', icon: <Route className="w-4 h-4" /> },
    { id: 'onboarding', code: 'E', label: 'Onboarding & First 60s', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'storymap', code: 'F', label: 'Story Map & MVP Planner', icon: <Layers className="w-4 h-4" /> },
    { id: 'edgecases', code: 'G', label: 'Edge Cases & Accessibility', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'validation', code: 'H', label: 'Validation Plan & Metrics', icon: <FlaskConical className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-8 text-[#172033]">
      {/* Studio Header & Epistemic Honesty Banner */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
              USER RESEARCH, STORIES & END-TO-END JOURNEY STUDIO · CENTRAL PROMISE: &ldquo;NEVER FIND OUT TOO LATE&rdquo;
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#172033]">
              One Coherent Product Adapting to 6 Indian Student & Early-Career Contexts
            </h2>
            <p className="text-sm sm:text-base text-[#64748B] leading-relaxed">
              Grounded in Indian academic calendars, graduation batches, and verification realities.
              Every persona, JTBD, testable user story, and journey below connects directly to
              helping users discover relevant opportunities while there is still time to act.
            </p>
          </div>

          <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-4 text-xs space-y-1.5 shrink-0 max-w-sm">
            <div className="flex items-center gap-1.5 font-semibold text-[#0F766E]">
              <Info className="w-4 h-4 shrink-0" />
              <span>Epistemic Research Integrity</span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              All 6 personas are explicitly labeled <strong>Provisional Personas</strong>. Zero
              interview quotes or survey percentages have been fabricated.
            </p>
          </div>
        </div>

        {/* Module Navigation Bar (A-H) */}
        <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap gap-2">
          {studioModules.map((mod) => {
            const isActive = activeSubTab === mod.id;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveSubTab(mod.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer border ${
                  isActive
                    ? 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                    : 'bg-[#FAFAFC] text-[#172033] border-[#E2E8F0] hover:border-[#4338CA]/40'
                }`}
              >
                <span className="font-mono text-xs opacity-75">{mod.code}.</span>
                {mod.icon}
                <span>{mod.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =====================================================================
          MODULE A: PERSONA EXPLORER (6 PROVISIONAL PERSONAS)
         ===================================================================== */}
      {activeSubTab === 'personas' && (
        <div className="space-y-8">
          {/* MVP Persona Priority & Hierarchy Summary */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
              MVP PERSONA PRIORITIZATION & GUARDRAILS
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-[#4338CA]/6 border border-[#4338CA]/25 space-y-1.5">
                <div className="font-bold text-sm text-[#4338CA]">
                  {PERSONA_MVP_HIERARCHY_SUMMARY.primaryMvpPersona.title}
                </div>
                <p className="text-[#172033] leading-relaxed">
                  {PERSONA_MVP_HIERARCHY_SUMMARY.primaryMvpPersona.rationale}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#0F766E]/6 border border-[#0F766E]/25 space-y-1.5">
                <div className="font-bold text-sm text-[#0F766E]">
                  {PERSONA_MVP_HIERARCHY_SUMMARY.coPrimaryMvpPersona.title}
                </div>
                <p className="text-[#172033] leading-relaxed">
                  {PERSONA_MVP_HIERARCHY_SUMMARY.coPrimaryMvpPersona.rationale}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5">
                <div className="font-bold text-sm text-[#172033]">
                  {PERSONA_MVP_HIERARCHY_SUMMARY.guardrailPersona.title}
                </div>
                <p className="text-[#64748B] leading-relaxed">
                  {PERSONA_MVP_HIERARCHY_SUMMARY.guardrailPersona.rationale}
                </p>
              </div>
            </div>
          </div>

          {/* 6 Persona Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {USER_PERSONAS.map((persona) => {
              const isSelected = persona.code === selectedPersonaCode;
              return (
                <div
                  key={persona.id}
                  onClick={() => setSelectedPersonaCode(persona.code)}
                  className={`p-5 rounded-xl border transition-all cursor-pointer flex flex-col justify-between space-y-4 ${
                    isSelected
                      ? 'bg-[#4338CA]/5 border-[#4338CA] ring-1 ring-[#4338CA] shadow-xs'
                      : 'bg-white border-[#E2E8F0] hover:border-[#4338CA]/40'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="font-bold text-[#4338CA]">
                        PERSONA {persona.code} · {persona.careerAndAcademicContext.graduationBatch}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                        Provisional
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-[#172033]">{persona.archetypeName}</h3>
                    <div className="text-xs font-medium text-[#0F766E]">{persona.mvpRole}</div>
                    <p className="text-xs text-[#64748B] leading-relaxed line-clamp-3">
                      {persona.shortProfile}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#E2E8F0] space-y-2 text-xs">
                    <div>
                      <span className="font-semibold text-[#172033]">Top Valued Feature: </span>
                      <span className="text-[#64748B]">{persona.featuresValuedMost[0]}</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] font-mono text-[#4338CA] font-semibold">
                        {isSelected ? 'Currently Inspecting Below ↓' : 'Click to Inspect Full Profile →'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Full 17-Point Deep-Dive Inspector for Selected Persona */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
              <div className="space-y-1">
                <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
                  FULL 17-POINT PROVISIONAL PERSONA SPECIFICATION · PERSONA {selectedPersona.code}
                </div>
                <h3 className="text-2xl font-bold text-[#172033]">
                  {selectedPersona.archetypeName} — {selectedPersona.representativeName}
                </h3>
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1 inline-block">
                  {selectedPersona.provisionalNotice}
                </p>
              </div>

              {onApplyPersonaPreset && (
                <button
                  type="button"
                  onClick={() =>
                    onApplyPersonaPreset(
                      selectedPersona.livePassportPreset,
                      `Persona ${selectedPersona.code}: ${selectedPersona.archetypeName}`
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#4338CA] hover:bg-[#3730A3] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer shrink-0 shadow-xs"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Simulate Persona {selectedPersona.code} in Live Opportunity Radar</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Academic & Career Context Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-[#FAFAFC] p-4 rounded-xl border border-[#E2E8F0] text-xs">
              <div>
                <div className="font-semibold text-[#172033]">Stage & Batch</div>
                <div className="text-[#64748B] mt-0.5">
                  {selectedPersona.careerAndAcademicContext.academicStage} ·{' '}
                  {selectedPersona.careerAndAcademicContext.graduationBatch}
                </div>
                <div className="font-semibold text-[#172033] mt-2">Degree & Branch</div>
                <div className="text-[#64748B] mt-0.5">
                  {selectedPersona.careerAndAcademicContext.degreeAndBranch}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#172033]">Institution Context</div>
                <div className="text-[#64748B] mt-0.5 leading-relaxed">
                  {selectedPersona.careerAndAcademicContext.institutionContext}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#172033]">Connectivity & Time</div>
                <div className="text-[#64748B] mt-0.5 leading-relaxed">
                  {selectedPersona.careerAndAcademicContext.locationAndConnectivity} (
                  {selectedPersona.careerAndAcademicContext.timeAvailability})
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#172033]">Trigger to Seek {activeBrandName}</div>
                <div className="text-[#4338CA] font-medium mt-0.5 leading-relaxed">
                  {selectedPersona.triggerToSeekMaukaLoop}
                </div>
              </div>
            </div>

            {/* Goals, Frustrations, Discovery Methods */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
              <div className="space-y-2">
                <h4 className="font-mono uppercase font-bold text-[#0F766E]">
                  Primary Goals & Functional Needs
                </h4>
                <ul className="space-y-2 text-[#172033]">
                  {selectedPersona.primaryGoals.map((g, i) => (
                    <li key={i} className="p-2.5 rounded bg-[#FAFAFC] border border-[#E2E8F0]">
                      • {g}
                    </li>
                  ))}
                  {selectedPersona.functionalNeeds.map((fn, i) => (
                    <li key={`fn-${i}`} className="p-2.5 rounded bg-[#0F766E]/5 border border-[#0F766E]/20">
                      ✓ {fn}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <h4 className="font-mono uppercase font-bold text-rose-700">
                  Major Frustrations & Current Methods
                </h4>
                <div className="p-2.5 rounded bg-slate-100 text-[#64748B] mb-2">
                  <strong className="text-[#172033]">Current Discovery: </strong>
                  {selectedPersona.currentDiscoveryMethods.join(' · ')}
                </div>
                <ul className="space-y-2 text-[#172033]">
                  {selectedPersona.majorFrustrations.map((f, i) => (
                    <li key={i} className="p-2.5 rounded bg-rose-50/50 border border-rose-200/80">
                      × {f}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <h4 className="font-mono uppercase font-bold text-[#4338CA]">
                  Trust Requirements & Likely Objections
                </h4>
                <ul className="space-y-2 text-[#172033]">
                  {selectedPersona.informationRequiredToTrust.map((t, i) => (
                    <li key={i} className="p-2.5 rounded bg-[#FAFAFC] border border-[#E2E8F0]">
                      <strong className="text-[#0F766E]">Trust Req:</strong> {t}
                    </li>
                  ))}
                  {selectedPersona.likelyObjections.map((obj, i) => (
                    <li key={`obj-${i}`} className="p-2.5 rounded bg-amber-50/60 border border-amber-200">
                      <strong className="text-amber-900">Objection:</strong> {obj}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Feature Fit, Retention Drivers & Abandonment Triggers */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-[#E2E8F0] text-xs">
              <div className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5">
                <div className="font-bold text-[#0F766E]">Features Valued Most</div>
                <ul className="space-y-1 text-[#172033]">
                  {selectedPersona.featuresValuedMost.map((f, i) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5">
                <div className="font-bold text-[#64748B]">Features Probably Not Needed</div>
                <ul className="space-y-1 text-[#64748B]">
                  {selectedPersona.featuresProbablyNotNeeded.map((f, i) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5">
                <div className="font-bold text-[#4338CA]">What Makes Them Return</div>
                <ul className="space-y-1 text-[#172033]">
                  {selectedPersona.whatMakesThemReturn.map((f, i) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
              </div>
              <div className="p-3.5 rounded-lg bg-rose-50/40 border border-rose-200 space-y-1.5">
                <div className="font-bold text-rose-700">What Makes Them Stop Using</div>
                <ul className="space-y-1 text-[#172033]">
                  {selectedPersona.whatMakesThemStopUsing.map((f, i) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Provisional Success Scenario & Assumptions Requiring Validation */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t border-[#E2E8F0] text-xs">
              <div className="p-4 rounded-xl bg-[#0F766E]/6 border border-[#0F766E]/25 space-y-2">
                <div className="font-mono uppercase font-bold text-[#0F766E]">
                  Provisional Success Scenario & Candidate Metrics
                </div>
                <p className="text-[#172033] leading-relaxed">
                  {selectedPersona.provisionalSuccessScenario}
                </p>
                <div className="pt-2 space-y-1">
                  {selectedPersona.candidateSuccessMetrics.map((m) => (
                    <div key={m.metricName} className="font-mono text-[11px] text-[#172033]">
                      <strong>{m.metricName}:</strong> {m.targetDirection} — {m.definition}
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2">
                <div className="font-mono uppercase font-bold text-amber-900">
                  Assumptions Requiring Human Validation
                </div>
                <div className="space-y-2">
                  {selectedPersona.assumptionsRequiringValidation.map((item, idx) => (
                    <div key={idx} className="bg-white p-2.5 rounded border border-amber-200/80 space-y-1">
                      <div className="font-semibold text-[#172033]">{item.assumption}</div>
                      <div className="text-[11px] text-[#64748B]">
                        <span className="font-mono text-[#4338CA]">{item.epistemicType}</span> ·{' '}
                        <strong>Validation:</strong> {item.validationMethod}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE B: JOBS-TO-BE-DONE (JTBD) EXPLORER
         ===================================================================== */}
      {activeSubTab === 'jtbd' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                B. Jobs-to-Be-Done (JTBD) Framework ({filteredJtbd.length} Core Jobs)
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Users hire {activeBrandName} to accomplish concrete life outcomes—not merely to
                &ldquo;use features.&rdquo; Priority rankings are labeled provisional pending
                interview validation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={jtbdPersonaFilter}
                onChange={(e) => setJtbdPersonaFilter(e.target.value as 'ALL' | PersonaCode)}
                aria-label="Filter JTBD by Persona"
                className="text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Personas (A–F)</option>
                {USER_PERSONAS.map((p) => (
                  <option key={p.code} value={p.code}>
                    Persona {p.code}: {p.archetypeName}
                  </option>
                ))}
              </select>

              <select
                value={jtbdCategoryFilter}
                onChange={(e) => setJtbdCategoryFilter(e.target.value)}
                aria-label="Filter JTBD by Job Category"
                className="text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
              >
                <option value="ALL">All Job Categories</option>
                <option value="Eligibility & Discovery">Eligibility & Discovery</option>
                <option value="Deadline & Urgency">Deadline & Urgency</option>
                <option value="Preparation & Recurring Cycles">Preparation & Recurring Cycles</option>
                <option value="Verification & Trust">Verification & Trust</option>
                <option value="Tracking & Organization">Tracking & Organization</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredJtbd.map((job) => (
              <div
                key={job.id}
                className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono">
                    <span className="font-bold text-[#4338CA]">
                      {job.code} · {job.jobCategory}
                    </span>
                    <span className="text-[#0F766E] font-semibold">
                      Urgency {job.provisionalRanking.urgencyScore}/10 · Impact{' '}
                      {job.provisionalRanking.impactScore}/10 (Provisional)
                    </span>
                  </div>

                  <h4 className="text-base font-bold text-[#172033]">
                    &ldquo;{job.coreQuoteForm}&rdquo;
                  </h4>

                  <div className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] text-xs space-y-1.5 leading-relaxed">
                    <div>
                      <strong className="text-[#4338CA]">When (Situation): </strong>
                      <span className="text-[#172033]">{job.situationTrigger}</span>
                    </div>
                    <div>
                      <strong className="text-[#0F766E]">I want to (Job): </strong>
                      <span className="text-[#172033]">{job.jobStatement}</span>
                    </div>
                    <div>
                      <strong className="text-[#172033]">So I can (Outcome): </strong>
                      <span className="text-[#172033]">{job.desiredOutcome}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-rose-50/40 border border-rose-200/80">
                      <div className="font-semibold text-rose-800 mb-1">Current Obstacle</div>
                      <p className="text-[#64748B]">{job.obstaclePreventingSuccess}</p>
                    </div>
                    <div className="p-3 rounded-lg bg-amber-50/40 border border-amber-200/80">
                      <div className="font-semibold text-amber-900 mb-1">
                        Why Current Alternative Fails
                      </div>
                      <p className="text-[#64748B]">
                        <strong>Alternative:</strong> {job.currentAlternative} —{' '}
                        {job.whyAlternativeIsInsufficient}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#64748B]">
                  <span>Target: {job.personaLabel}</span>
                  <span>
                    Freq: {job.provisionalRanking.expectedFrequency} ·{' '}
                    {job.provisionalRanking.evidenceConfidence}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE C: USER STORY BACKLOG (CAPABILITIES A-I)
         ===================================================================== */}
      {activeSubTab === 'stories' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#172033]">
                  C. Testable User Story Backlog ({filteredStories.length} Stories across Capabilities A–I)
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B]">
                  Every story includes Given/When/Then acceptance criteria, edge cases, and
                  transparent implementation status. Priority overrides below are stored in local
                  session state.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={storyCapabilityFilter}
                  onChange={(e) =>
                    setStoryCapabilityFilter(e.target.value as 'ALL' | CapabilityAreaCode)
                  }
                  aria-label="Filter stories by capability area"
                  className="text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
                >
                  <option value="ALL">All 9 Capabilities (A–I)</option>
                  {CAPABILITY_AREAS.map((cap) => (
                    <option key={cap.code} value={cap.code}>
                      {cap.code}. {cap.name}
                    </option>
                  ))}
                </select>

                <select
                  value={storyPersonaFilter}
                  onChange={(e) => setStoryPersonaFilter(e.target.value)}
                  aria-label="Filter stories by persona"
                  className="text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
                >
                  <option value="ALL">All Personas</option>
                  {USER_PERSONAS.map((p) => (
                    <option key={p.code} value={p.code}>
                      Persona {p.code} ({p.archetypeName})
                    </option>
                  ))}
                  <option value="ADMIN">Platform Administrator</option>
                </select>

                <select
                  value={storyPriorityFilter}
                  onChange={(e) =>
                    setStoryPriorityFilter(e.target.value as 'ALL' | StoryPriority)
                  }
                  aria-label="Filter stories by priority"
                  className="text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
                >
                  <option value="ALL">All Priorities (P0–P3)</option>
                  <option value="P0">P0 Only</option>
                  <option value="P1">P1 Only</option>
                  <option value="P2">P2 Only</option>
                  <option value="P3">P3 Only</option>
                </select>

                <select
                  value={storyMvpFilter}
                  onChange={(e) =>
                    setStoryMvpFilter(e.target.value as 'ALL' | 'MVP_ONLY' | 'POST_MVP')
                  }
                  aria-label="Filter stories by MVP inclusion"
                  className="text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
                >
                  <option value="ALL">All MVP Statuses</option>
                  <option value="MVP_ONLY">Needed for MVP</option>
                  <option value="POST_MVP">Post-MVP</option>
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {filteredStories.map((story) => (
              <div
                key={story.id}
                className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs font-bold px-2.5 py-1 rounded bg-[#4338CA]/10 text-[#4338CA]">
                      {story.id} · Capability {story.capabilityCode} ({story.capabilityName})
                    </span>
                    <span className="text-xs text-[#64748B] font-medium">
                      Persona: <strong className="text-[#172033]">{story.personaName}</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <select
                      value={story.effectivePriority}
                      onChange={(e) =>
                        setLocalStoryPriorityOverrides((prev) => ({
                          ...prev,
                          [story.id]: e.target.value as StoryPriority,
                        }))
                      }
                      aria-label={`Priority for ${story.id}`}
                      className="text-xs font-mono font-bold px-2.5 py-1 rounded border border-[#E2E8F0] bg-[#FAFAFC] text-[#172033]"
                    >
                      <option value="P0">P0</option>
                      <option value="P1">P1</option>
                      <option value="P2">P2</option>
                      <option value="P3">P3</option>
                    </select>
                    <span className="text-xs font-mono px-2.5 py-1 rounded bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/25">
                      {story.implementationStatus}
                    </span>
                  </div>
                </div>

                <p className="text-sm sm:text-base font-semibold text-[#172033] leading-relaxed">
                  &ldquo;{story.userStory}&rdquo;
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
                  <div className="lg:col-span-7 p-4 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-2">
                    <div className="font-mono uppercase font-bold text-[#0F766E]">
                      Testable Acceptance Criteria (Given / When / Then)
                    </div>
                    <ul className="space-y-1.5 text-[#172033] leading-relaxed">
                      {story.acceptanceCriteria.map((ac, i) => (
                        <li key={i}>✓ {ac}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="lg:col-span-5 p-4 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-2">
                    <div className="font-mono uppercase font-bold text-amber-800">
                      Edge Cases, Preconditions & Metric
                    </div>
                    <div>
                      <strong>Precondition: </strong>
                      <span className="text-[#64748B]">{story.preconditions}</span>
                    </div>
                    <ul className="space-y-1 text-[#64748B]">
                      {story.edgeCases.map((ec, i) => (
                        <li key={i}>• Edge Case: {ec}</li>
                      ))}
                    </ul>
                    <div className="pt-1 border-t border-[#E2E8F0] text-[#4338CA] font-medium">
                      <strong>Success Metric:</strong> {story.successMetric}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE D: 8 END-TO-END USER JOURNEYS
         ===================================================================== */}
      {activeSubTab === 'journeys' && (
        <div className="space-y-6">
          {/* Journey Selector Pills */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                D. 8 End-to-End User Journeys (Responsive Stage-by-Stage Explorer)
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Select any of the 8 core user journeys below to inspect its trigger, stage-by-stage
                screens, emotional friction, abandonment mitigations, failure paths, and recovery
                behaviors.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {END_TO_END_USER_JOURNEYS.map((j) => {
                const isSelected = j.id === selectedJourney.id;
                return (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => setSelectedJourneyId(j.id)}
                    className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#4338CA] text-white border-[#4338CA] shadow-xs'
                        : 'bg-[#FAFAFC] text-[#172033] border-[#E2E8F0] hover:border-[#4338CA]/40'
                    }`}
                  >
                    <div className="text-[11px] font-mono opacity-80">
                      JOURNEY 0{j.journeyNumber} · PERSONA {j.personaCode}
                    </div>
                    <div className="text-xs font-bold mt-0.5 line-clamp-2">{j.title}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Journey Detail Card */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
            <div className="border-b border-[#E2E8F0] pb-5 space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
                END-TO-END JOURNEY SPECIFICATION · PERSONA {selectedJourney.personaCode}
              </div>
              <h3 className="text-xl sm:text-2xl font-bold text-[#172033]">
                {selectedJourney.title}
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">{selectedJourney.personaAndContext}</p>
            </div>

            {/* Top Context Summary Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#FAFAFC] p-4 rounded-xl border border-[#E2E8F0] text-xs">
              <div>
                <div className="font-semibold text-[#172033]">Trigger & Entry Point</div>
                <p className="text-[#64748B] mt-0.5">{selectedJourney.trigger}</p>
                <div className="font-mono text-[11px] text-[#4338CA] mt-1">
                  Entry: {selectedJourney.entryPoint}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#172033]">User Goal & Account Requirement</div>
                <p className="text-[#64748B] mt-0.5">{selectedJourney.userGoal}</p>
                <div className="text-[#0F766E] font-medium mt-1">
                  Auth: {selectedJourney.signupOrAccountRequirements}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#172033]">Successful End State & Metric</div>
                <p className="text-[#172033] mt-0.5">{selectedJourney.successfulEndState}</p>
                <div className="font-mono text-[11px] text-[#4338CA] mt-1">
                  Metric: {selectedJourney.measurableSuccessCriteria}
                </div>
              </div>
            </div>

            {/* Responsive Stage-by-Stage Cards (Avoids horizontal scrolling table on mobile) */}
            <div className="space-y-3">
              <h4 className="text-sm font-mono uppercase tracking-wider font-bold text-[#172033]">
                Stage-by-Stage Progression ({selectedJourney.stages.length} Stages)
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {selectedJourney.stages.map((st, idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2.5 flex flex-col justify-between text-xs"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between font-mono">
                        <span className="px-2 py-0.5 rounded bg-[#4338CA] text-white font-bold">
                          0{idx + 1}. {st.stage}
                        </span>
                        <span className="text-[11px] text-[#64748B]">{st.screenEncountered}</span>
                      </div>
                      <div>
                        <strong className="text-[#172033]">User Action: </strong>
                        <span className="text-[#64748B]">{st.userAction}</span>
                      </div>
                      <div>
                        <strong className="text-[#172033]">Information Displayed: </strong>
                        <span className="text-[#64748B]">{st.informationDisplayed}</span>
                      </div>
                      <div className="p-2.5 rounded bg-white border border-[#E2E8F0]">
                        <strong className="text-[#0F766E]">System Response: </strong>
                        <span className="text-[#172033]">{st.systemResponse}</span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#E2E8F0] space-y-1 text-[11px]">
                      <div className="text-[#64748B]">
                        <strong className="text-[#172033]">Emotion:</strong>{' '}
                        {st.userEmotionAndConfusion}
                      </div>
                      <div className="text-amber-800">
                        <strong>Friction Mitigation:</strong> {st.abandonmentRiskAndMitigation}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Decisions, Failure Scenarios & Recovery Paths */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-[#E2E8F0] text-xs">
              <div className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5">
                <div className="font-bold text-[#4338CA]">Decisions & Branches</div>
                <ul className="space-y-1 text-[#64748B]">
                  {selectedJourney.decisionsAndBranches.map((b, i) => (
                    <li key={i}>• {b}</li>
                  ))}
                </ul>
              </div>
              <div className="p-4 rounded-xl bg-rose-50/40 border border-rose-200 space-y-1.5">
                <div className="font-bold text-rose-800">Potential Failure Scenarios</div>
                <ul className="space-y-1 text-[#172033]">
                  {selectedJourney.failureScenarios.map((f, i) => (
                    <li key={i}>× {f}</li>
                  ))}
                </ul>
              </div>
              <div className="p-4 rounded-xl bg-[#0F766E]/6 border border-[#0F766E]/25 space-y-1.5">
                <div className="font-bold text-[#0F766E]">Recovery Paths & Trust Signals</div>
                <ul className="space-y-1 text-[#172033]">
                  {selectedJourney.recoveryPaths.map((r, i) => (
                    <li key={i}>✓ {r}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE E: ONBOARDING FLOW, FIRST 60s & PROGRESSIVE DISCLOSURE
         ===================================================================== */}
      {activeSubTab === 'onboarding' && (
        <div className="space-y-8">
          {/* Comparison of Onboarding Approaches A, B, C */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#172033]">
              E1. Onboarding Strategy Trade-Off Analysis (Options A, B, and C)
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              {ONBOARDING_APPROACH_COMPARISON.map((opt) => (
                <div
                  key={opt.code}
                  className={`p-5 rounded-xl border space-y-3 ${
                    opt.verdict.includes('Recommended')
                      ? 'bg-[#0F766E]/6 border-[#0F766E]'
                      : opt.verdict === 'Rejected'
                      ? 'bg-rose-50/30 border-rose-200'
                      : 'bg-[#FAFAFC] border-[#E2E8F0]'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold text-[#172033]">OPTION {opt.code}</span>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        opt.verdict.includes('Recommended')
                          ? 'bg-[#0F766E] text-white'
                          : opt.verdict === 'Rejected'
                          ? 'bg-rose-700 text-white'
                          : 'bg-slate-200 text-slate-800'
                      }`}
                    >
                      {opt.verdict}
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[#172033]">{opt.name}</h4>
                  <p className="text-[#64748B] leading-relaxed">{opt.description}</p>
                  <div className="pt-2 border-t border-[#E2E8F0] text-[#172033]">
                    <strong>Rationale:</strong> {opt.rationale}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Progressive Onboarding Simulator */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-mono uppercase tracking-wider text-[#4338CA] font-semibold">
                  INTERACTIVE ONBOARDING PROTOTYPE vs. LIVE APPLICATIONPASSPORT
                </div>
                <h3 className="text-lg font-bold text-[#172033] mt-0.5">
                  E2. Test How Progressive Questions Adapt the Discovery Feed
                </h3>
                <p className="text-xs text-[#64748B]">
                  Adjust the 2 core questions + 2 progressive questions below to preview how the
                  experience adapts—or click &ldquo;Apply to Live Opportunity Radar&rdquo; to update
                  your real session Passport.
                </p>
              </div>
              {onApplyPersonaPreset && (
                <button
                  type="button"
                  onClick={() =>
                    onApplyPersonaPreset(
                      {
                        academicStage: simStage,
                        graduationYear: simBatch,
                        degree: simDegree,
                        branch: 'Computer Science & Engineering (CSE)',
                        experienceMonths: simStage === 'Early Career (0-3 Yrs)' ? 18 : 0,
                        skills: ['Python', 'SQL', 'TypeScript'],
                        qualifiedExams: simExam === 'None' ? [] : [simExam],
                      },
                      `Custom Onboarding (${simStage} · Class of ${simBatch})`
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0F766E]/90 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                >
                  <span>Apply to Live Opportunity Radar</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] text-xs">
              <div>
                <label className="block font-semibold text-[#172033] mb-1">
                  1. Academic Stage (Asked in Hero)
                </label>
                <select
                  value={simStage}
                  onChange={(e) =>
                    setSimStage(
                      e.target.value as UserPersona['livePassportPreset']['academicStage']
                    )
                  }
                  className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-lg"
                >
                  <option value="First Year">First Year</option>
                  <option value="Second Year">Second Year</option>
                  <option value="Third Year">Third Year</option>
                  <option value="Final Year">Final Year</option>
                  <option value="Recent Graduate">Recent Graduate</option>
                  <option value="Early Career (0-3 Yrs)">Early Career (0-3 Yrs)</option>
                </select>
                <div className="text-[11px] text-[#64748B] mt-1">
                  Optional · Immediately filters stage-restricted opportunities.
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#172033] mb-1">
                  2. Graduation Batch (Asked in Hero)
                </label>
                <select
                  value={simBatch}
                  onChange={(e) => setSimBatch(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-lg font-mono"
                >
                  {[2024, 2025, 2026, 2027, 2028, 2029].map((yr) => (
                    <option key={yr} value={yr}>
                      Class of {yr}
                    </option>
                  ))}
                </select>
                <div className="text-[11px] text-[#64748B] mt-1">
                  Optional · Prevents viewing off-campus drives for other batches.
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#172033] mb-1">
                  3. Degree (Progressive Step 2)
                </label>
                <select
                  value={simDegree}
                  onChange={(e) => setSimDegree(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-lg"
                >
                  <option value="B.Tech / B.E.">B.Tech / B.E.</option>
                  <option value="B.Sc / BCA">B.Sc / BCA</option>
                  <option value="M.Tech / MCA">M.Tech / MCA</option>
                  <option value="M.Sc / PhD">M.Sc / PhD</option>
                </select>
                <div className="text-[11px] text-[#64748B] mt-1">
                  Optional · Matches degree-specific research & PSU rules.
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#172033] mb-1">
                  4. Qualified Exam (Progressive Step 2)
                </label>
                <select
                  value={simExam}
                  onChange={(e) => setSimExam(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-lg"
                >
                  <option value="None">None / Not Taken Yet</option>
                  <option value="GATE">GATE</option>
                  <option value="UGC-NET / CSIR-NET">UGC-NET / CSIR-NET</option>
                  <option value="TCS NQT">TCS NQT</option>
                  <option value="JEE Main / Advanced">JEE Main / Advanced</option>
                </select>
                <div className="text-[11px] text-[#64748B] mt-1">
                  Optional · Unlocks exam-mandatory government & JRF roles.
                </div>
              </div>
            </div>
          </div>

          {/* First 60 Seconds Blueprint & Field-by-Field Specification */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-[#172033]">
                E3. The First 60 Seconds of Product Use
              </h3>
              <div className="space-y-3">
                {FIRST_60_SECONDS_BLUEPRINT.map((step) => (
                  <div
                    key={step.windowSeconds}
                    className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold text-[#4338CA]">{step.windowSeconds}</span>
                      <span className="font-semibold text-[#172033]">{step.title}</span>
                    </div>
                    <p className="text-[#64748B] leading-relaxed">{step.userExperience}</p>
                    <div className="text-[11px] text-[#0F766E] font-medium">
                      Mechanism: {step.productMechanism}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-[#172033]">
                E4. Field-by-Field Onboarding & Privacy Specification
              </h3>
              <div className="space-y-2.5">
                {ONBOARDING_FIELD_SPECIFICATION.map((f) => (
                  <div
                    key={f.id}
                    className={`p-3.5 rounded-lg border text-xs space-y-1 ${
                      f.isRequired.includes('Do Not Collect')
                        ? 'bg-rose-50/40 border-rose-200'
                        : 'bg-[#FAFAFC] border-[#E2E8F0]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#172033]">{f.fieldName}</span>
                      <span className="font-mono text-[11px] text-[#4338CA]">
                        {f.whenAsked} · {f.isRequired}
                      </span>
                    </div>
                    <p className="text-[#64748B]">{f.whyNeeded}</p>
                    <div className="text-[11px] text-[#0F766E]">
                      <strong>Privacy:</strong> {f.privacyConsideration}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Progressive Information Disclosure (Card vs. Detail Drawer) */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="text-base font-bold text-[#172033]">
              E5. Progressive Information & Trust Disclosure (Card vs. Detail Drawer)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {INFORMATION_DISCLOSURE_HIERARCHY.map((info) => (
                <div
                  key={info.id}
                  className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5"
                >
                  <div className="text-[11px] font-mono font-semibold text-[#4338CA]">
                    {info.placement}
                  </div>
                  <div className="font-bold text-[#172033]">{info.fieldName}</div>
                  <p className="text-[#64748B]">{info.whyItMatters}</p>
                  <div className="text-[11px] text-[#0F766E]">
                    <strong>Rule:</strong> {info.honestyRule}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE F: USER STORY MAP & MVP BOUNDARY PLANNER
         ===================================================================== */}
      {activeSubTab === 'storymap' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-2">
            <h3 className="text-lg font-bold text-[#172033]">
              F. End-to-End User Story Map & Explicit MVP Boundaries
            </h3>
            <p className="text-xs sm:text-sm text-[#64748B]">
              Maps the 7 backbone user activities across MVP Slice (Live Today), Next Release,
              Later Enhancements, and Deferred Scope—explicitly distinguishing working backend/local
              functionality from deferred external integrations.
            </p>
          </div>

          <div className="space-y-4">
            {USER_STORY_MAP.map((act) => (
              <div
                key={act.activityNumber}
                className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
                  <div>
                    <h4 className="text-base font-bold text-[#172033]">{act.activityTitle}</h4>
                    <p className="text-xs text-[#4338CA] font-medium">
                      Answers: &ldquo;{act.userQuestionAnswered}&rdquo;
                    </p>
                  </div>
                  <span className="text-xs font-mono px-2.5 py-1 rounded bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/25">
                    {act.technicalRealityNote}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 rounded-lg bg-[#0F766E]/6 border border-[#0F766E]/25 space-y-1.5">
                    <div className="font-mono font-bold text-[#0F766E]">MVP Slice (Live Now)</div>
                    <ul className="space-y-1 text-[#172033]">
                      {act.mvpSliceStories.map((s, i) => (
                        <li key={i}>✓ {s}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-lg bg-[#4338CA]/6 border border-[#4338CA]/25 space-y-1.5">
                    <div className="font-mono font-bold text-[#4338CA]">Next Release (P1)</div>
                    <ul className="space-y-1 text-[#172033]">
                      {act.nextReleaseStories.map((s, i) => (
                        <li key={i}>• {s}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-1.5">
                    <div className="font-mono font-bold text-[#172033]">Later (P2)</div>
                    <ul className="space-y-1 text-[#64748B]">
                      {act.laterEnhancements.map((s, i) => (
                        <li key={i}>• {s}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-lg bg-rose-50/40 border border-rose-200 space-y-1.5">
                    <div className="font-mono font-bold text-rose-700">Deferred (Out of MVP)</div>
                    <ul className="space-y-1 text-[#64748B]">
                      {act.deferredItems.map((s, i) => (
                        <li key={i}>× {s}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE G: EDGE CASES, RECOVERY & ACCESSIBILITY / LOW-BANDWIDTH
         ===================================================================== */}
      {activeSubTab === 'edgecases' && (
        <div className="space-y-8">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                G1. 18 Core States, Failure Modes & Recovery Paths ({filteredEdgeCases.length})
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Defines plain-language interface behavior, data-preservation guarantees, and strict
                anti-deception rules across edge cases.
              </p>
            </div>
            <select
              value={edgeCaseCategoryFilter}
              onChange={(e) => setEdgeCaseCategoryFilter(e.target.value)}
              aria-label="Filter edge cases by category"
              className="text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
            >
              <option value="ALL">All 4 Edge-Case Categories (18 Cases)</option>
              <option value="Discovery & Profile States">Discovery & Profile States</option>
              <option value="Eligibility & Deadline Ambiguity">
                Eligibility & Deadline Ambiguity
              </option>
              <option value="Link Health & Data Integrity">Link Health & Data Integrity</option>
              <option value="Connectivity, Auth & Scale">Connectivity, Auth & Scale</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredEdgeCases.map((ec) => (
              <div
                key={ec.id}
                className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="font-bold text-[#4338CA]">
                    CASE #{ec.caseNumber} · {ec.category}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-[#172033]">{ec.scenarioTitle}</h4>
                <div className="space-y-1.5 text-[#64748B]">
                  <div>
                    <strong className="text-[#172033]">What the User Sees: </strong>
                    {ec.whatUserSees}
                  </div>
                  <div>
                    <strong className="text-[#0F766E]">Available Recovery Action: </strong>
                    {ec.availableAction}
                  </div>
                  <div>
                    <strong className="text-[#172033]">Saved Data & Alert Behavior: </strong>
                    {ec.whatHappensToSavedData} ({ec.whetherAlertIsSent})
                  </div>
                </div>
                <div className="p-2.5 rounded bg-rose-50/50 border border-rose-200 text-rose-900">
                  <strong>Never Falsely Claim: </strong>
                  {ec.whatSystemMustNeverFalselyClaim}
                </div>
              </div>
            ))}
          </div>

          {/* Accessibility, Mobile & Low-Bandwidth Requirements */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[#4338CA]" />
              <h3 className="text-lg font-bold text-[#172033]">
                G2. Accessibility, Mobile-First & Low-Bandwidth Engineering Standards
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {ACCESSIBILITY_AND_LOW_BANDWIDTH_SPECS.map((spec) => (
                <div
                  key={spec.id}
                  className="p-4 rounded-xl bg-[#FAFAFC] border border-[#E2E8F0] space-y-2"
                >
                  <div className="font-mono text-[11px] font-bold text-[#4338CA]">
                    {spec.category}
                  </div>
                  <h4 className="text-sm font-bold text-[#172033]">{spec.requirementTitle}</h4>
                  <p className="text-[#64748B] leading-relaxed">{spec.specification}</p>
                  <div className="text-[11px] text-[#0F766E] font-medium">
                    ✓ {spec.verificationCheck}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODULE H: VALIDATION PLAN & CANDIDATE PERSONA METRICS
         ===================================================================== */}
      {activeSubTab === 'validation' && (
        <div className="space-y-8">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-[#172033]">
                H1. User Research & Usability Validation Plan
              </h3>
              <p className="text-xs sm:text-sm text-[#64748B]">
                Explicitly distinguishes completed desk/ecosystem audits from planned human
                interviews and usability tests. Zero fabricated user quotes.
              </p>
            </div>
            <select
              value={validationStatusFilter}
              onChange={(e) =>
                setValidationStatusFilter(
                  e.target.value as
                    | 'ALL'
                    | 'Planned (Awaiting Human Participants)'
                    | 'Completed (Platform & Ecosystem Desk Audit)'
                )
              }
              aria-label="Filter validation studies by status"
              className="text-xs bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-[#172033]"
            >
              <option value="ALL">All Research Studies (Planned + Completed)</option>
              <option value="Planned (Awaiting Human Participants)">
                Planned Human Studies Only
              </option>
              <option value="Completed (Platform & Ecosystem Desk Audit)">
                Completed Desk Audits Only
              </option>
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredValidationItems.map((study) => (
              <div
                key={study.id}
                className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2 font-mono">
                  <span className="font-bold text-[#4338CA]">
                    {study.code} · {study.researchType}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded border font-semibold ${
                      study.researchStatus.includes('Completed')
                        ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {study.researchStatus}
                  </span>
                </div>
                <h4 className="text-sm sm:text-base font-bold text-[#172033]">
                  {study.researchQuestion}
                </h4>
                <div>
                  <strong className="text-[#172033]">Target Participants: </strong>
                  <span className="text-[#64748B]">{study.targetParticipantProfile}</span>
                </div>
                <div className="p-3 rounded-lg bg-[#FAFAFC] border border-[#E2E8F0] space-y-1">
                  <div className="font-semibold text-[#172033]">
                    Interview Prompts / Usability Tasks:
                  </div>
                  <ul className="space-y-1 text-[#64748B]">
                    {study.samplePromptsOrTasks.map((t, i) => (
                      <li key={i}>• {t}</li>
                    ))}
                  </ul>
                </div>
                <div className="pt-2 border-t border-[#E2E8F0] space-y-1">
                  <div className="text-[#0F766E]">
                    <strong>Candidate Success Metric:</strong> {study.candidateSuccessMetric}
                  </div>
                  <div className="text-[#4338CA]">
                    <strong>Product Decision Triggered:</strong> {study.decisionTriggeredByResult}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
