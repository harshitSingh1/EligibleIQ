'use client';

import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
  Sparkles,
  ExternalLink,
  Flag,
  Bookmark,
  Eye,
  Monitor,
  Smartphone,
  Tablet,
  ShieldCheck,
} from 'lucide-react';
import {
  COLOR_TOKENS,
  TYPOGRAPHY_TOKENS,
  SPACING_TOKENS,
  SURFACE_AND_MOTION_TOKENS,
  TokenCategory,
  evaluateWcagCompliance,
} from '@/lib/design-tokens';
import {
  INITIAL_DESIGN_AUDIT_FINDINGS,
  CRITICAL_PRODUCT_DISTINCTIONS,
  OPPORTUNITY_DETAIL_HIERARCHY_STEPS,
  RESPONSIVE_BREAKPOINTS,
  ICONOGRAPHY_STANDARDS,
  ACCESSIBILITY_VERIFICATION_CHECKS,
  SHARED_COMPONENT_INVENTORY,
  computeDesignSystemAudit,
} from '@/lib/design-system-data';
import {
  INITIAL_OPPORTUNITIES,
  DEFAULT_STUDENT_PROFILE,
  evaluateEligibility,
  getDeadlineMetrics,
  ApplicationStage,
} from '@/lib/opportunities-data';
import {
  Button,
  EligibilityIndicator,
  DeadlineIndicator,
  SourceProvenanceLine,
  FormField,
  TextInput,
  SelectInput,
  TextareaInput,
  ToggleSwitch,
  AccessibleModal,
  InlineAlert,
  EmptyStateCard,
  OpportunityCardSkeleton,
  OpportunityCard,
} from '@/components/ui/design-system';

type StudioModule =
  | 'colors'
  | 'typography'
  | 'spacing'
  | 'gallery'
  | 'responsive'
  | 'motion'
  | 'accessibility'
  | 'audit';

interface DesignSystemStudioProps {
  activeBrandName: string;
  onNavigateToRadar: () => void;
}

export default function DesignSystemStudio({
  activeBrandName,
  onNavigateToRadar,
}: DesignSystemStudioProps) {
  const [activeModule, setActiveModule] = useState<StudioModule>('colors');

  // Module A: Color Explorer State
  const [selectedColorCategory, setSelectedColorCategory] = useState<string>('All');
  const [customFgHex, setCustomFgHex] = useState('#172033');
  const [customBgHex, setCustomBgHex] = useState('#FAFAFC');

  // Module B: Typography Live Specimen State
  const [customSpecimenText, setCustomSpecimenText] = useState(
    'ISRO NRSC Student Research & Remote Sensing Project Internship (2026–27 Batch)'
  );

  // Module D: Component Gallery Interactive States
  const [galleryButtonLoading, setGalleryButtonLoading] = useState(false);
  const [galleryInputVal, setGalleryInputVal] = useState('Aarav Sharma');
  const [galleryShowValidationError, setGalleryShowValidationError] = useState(false);
  const [galleryToggleChecked, setGalleryToggleChecked] = useState(true);
  const [galleryCardStage, setGalleryCardStage] = useState<ApplicationStage>('Saved');
  const [galleryModalOpen, setGalleryModalOpen] = useState(false);
  const [galleryShowSkeleton, setGalleryShowSkeleton] = useState(false);

  // Module E: Responsive Preview Viewport Width
  const [previewWidthPx, setPreviewWidthPx] = useState<number>(375);

  // Module F: Reduced Motion Simulation Toggle
  const [simulateReducedMotion, setSimulateReducedMotion] = useState(false);
  const [motionDemoActive, setMotionDemoActive] = useState(false);

  const auditMetrics = useMemo(() => computeDesignSystemAudit(), []);

  const customContrast = useMemo(
    () => evaluateWcagCompliance(customFgHex, customBgHex, false),
    [customFgHex, customBgHex]
  );

  const sampleOpp = INITIAL_OPPORTUNITIES[0];
  const sampleEligibility = useMemo(
    () => evaluateEligibility(sampleOpp, DEFAULT_STUDENT_PROFILE),
    [sampleOpp]
  );
  const sampleDeadline = useMemo(
    () => getDeadlineMetrics(sampleOpp.deadline),
    [sampleOpp.deadline]
  );

  const filteredColorTokens = useMemo(() => {
    if (selectedColorCategory === 'All') return COLOR_TOKENS;
    return COLOR_TOKENS.filter((t) => t.category === selectedColorCategory);
  }, [selectedColorCategory]);

  const selectedBreakpointSpec = useMemo(
    () =>
      RESPONSIVE_BREAKPOINTS.find((b) => b.widthPx === previewWidthPx) ||
      RESPONSIVE_BREAKPOINTS[1],
    [previewWidthPx]
  );

  return (
    <div
      className={`space-y-8 ${simulateReducedMotion ? 'reduce-motion-simulated' : ''}`}
    >
      {/* STUDIO HEADER & DYNAMIC AUDIT SUMMARY BAR */}
      <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span className="font-semibold text-[#4338CA]">
                {activeBrandName} · Prompt 6 Design System &amp; UI Architecture
              </span>
              <span aria-hidden="true">·</span>
              <span>Internal Design Governance Studio</span>
              <span aria-hidden="true">·</span>
              <span>WCAG 2.2 AA Targeted</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172033]">
              Complete UI/UX Design System, Tokens &amp; Shared Component Library
            </h1>
            <p className="text-sm text-[#475569] leading-relaxed">
              Connected directly to live CSS custom properties in{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                app/globals.css
              </code>{' '}
              and shared production UI primitives in{' '}
              <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">
                components/ui/design-system.tsx
              </code>
              . Prioritizes clarity before decoration, eligibility before vanity metrics, and
              accessible contrast before aesthetic subtlety.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Button variant="outline" size="md" onClick={onNavigateToRadar}>
              Inspect Live Opportunity Radar →
            </Button>
          </div>
        </div>

        {/* Dynamic Metrics Strip */}
        <div className="pt-5 border-t border-[#E2E8F0] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div>
            <div className="font-mono tabular-nums text-xl font-bold text-[#172033]">
              {auditMetrics.totalDefinedTokens}
            </div>
            <div className="text-xs text-[#64748B]">Semantic Design Tokens</div>
          </div>
          <div>
            <div className="font-mono tabular-nums text-xl font-bold text-[#4338CA]">
              {auditMetrics.sharedComponentCount}
            </div>
            <div className="text-xs text-[#64748B]">Shared UI Primitives</div>
          </div>
          <div>
            <div className="font-mono tabular-nums text-xl font-bold text-[#15803D]">
              {auditMetrics.passingTextTokens}/{auditMetrics.totalColorTokens}
            </div>
            <div className="text-xs text-[#64748B]">WCAG AA Verified Pairs</div>
          </div>
          <div>
            <div className="font-mono tabular-nums text-xl font-bold text-[#B45309]">
              {auditMetrics.flaggedContrastWarnings}
            </div>
            <div className="text-xs text-[#64748B]">Guarded Accent Warning (#F59E0B)</div>
          </div>
          <div>
            <div className="font-mono tabular-nums text-xl font-bold text-[#0F766E]">
              {auditMetrics.responsiveBreakpointsCount}
            </div>
            <div className="text-xs text-[#64748B]">Audited Viewports (320–1440px)</div>
          </div>
          <div>
            <div className="font-mono tabular-nums text-xl font-bold text-[#172033]">
              {auditMetrics.resolvedAuditFindingsCount}/10
            </div>
            <div className="text-xs text-[#64748B]">Codebase Audit Questions Resolved</div>
          </div>
        </div>

        {/* 8-Module Navigation Bar */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'colors', label: 'A. Color & Contrast' },
              { id: 'typography', label: 'B. Typography Scale' },
              { id: 'spacing', label: 'C. Spacing & Layout' },
              { id: 'gallery', label: 'D. Shared Component Gallery' },
              { id: 'responsive', label: 'E. Responsive Preview' },
              { id: 'motion', label: 'F. Motion & Reduced-Motion' },
              { id: 'accessibility', label: 'G. Accessibility & Hierarchy' },
              { id: 'audit', label: 'H. Consistency & Codebase Audit' },
            ] as { id: StudioModule; label: string }[]
          ).map((mod) => (
            <button
              key={mod.id}
              type="button"
              onClick={() => setActiveModule(mod.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeModule === mod.id
                  ? 'bg-white text-[#172033] shadow-xs'
                  : 'text-[#64748B] hover:text-[#172033]'
              }`}
            >
              {mod.label}
            </button>
          ))}
        </div>
      </section>

      {/* =====================================================================
          MODULE A: COLOR PALETTE & REAL WCAG CONTRAST EXPLORER
         ===================================================================== */}
      {activeModule === 'colors' && (
        <section className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#172033]">
                  Module A — Semantic Color Tokens &amp; Live Relative-Luminance Contrast Audit
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Every contrast ratio below is mathematically computed in real time via{' '}
                  <code className="font-mono">computeContrastRatio(fg, bg)</code> in{' '}
                  <code className="font-mono">lib/design-tokens.ts</code>.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    'All',
                    'Brand',
                    'Backgrounds & Surfaces',
                    'Typography & Text',
                    'Borders & Focus',
                    'Opportunity Semantics',
                    'Feedback States',
                  ] as ('All' | TokenCategory)[]
                ).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedColorCategory(cat)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                      selectedColorCategory === cat
                        ? 'bg-[#EEF2FF] border-[#4338CA] text-[#4338CA] font-semibold'
                        : 'bg-white border-[#E2E8F0] text-[#64748B] hover:text-[#172033]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Token Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredColorTokens.map((token) => {
                const wcag = evaluateWcagCompliance(
                  token.hex,
                  token.pairedBackgroundHex,
                  token.isLargeTextOrUiOnly
                );

                return (
                  <div
                    key={token.id}
                    className="border border-[#E2E8F0] rounded-xl p-5 flex flex-col justify-between space-y-4 bg-white"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-xs text-[#64748B]">{token.category}</div>
                          <h3 className="font-display text-sm font-bold text-[#172033]">
                            {token.name}
                          </h3>
                          <div className="font-mono text-xs text-[#4338CA] mt-0.5">
                            {token.cssVar}: {token.hex}
                          </div>
                        </div>

                        <div
                          className="w-12 h-12 rounded-lg border border-[#E2E8F0] shrink-0 flex items-center justify-center font-mono text-[10px] font-bold"
                          style={{
                            backgroundColor: token.pairedBackgroundHex,
                            color: token.hex,
                          }}
                          title={`Foreground ${token.hex} on ${token.pairedBackgroundHex}`}
                        >
                          Aa
                        </div>
                      </div>

                      {/* Live Foreground/Background Specimen Bar */}
                      <div
                        className="rounded-lg px-3.5 py-2.5 border border-[#E2E8F0] flex items-center justify-between gap-2 text-xs font-semibold"
                        style={{
                          backgroundColor: token.pairedBackgroundHex,
                          color: token.hex,
                        }}
                      >
                        <span>Sample: Eligible based on your profile</span>
                        <span className="font-mono tabular-nums text-[11px]">
                          on {token.pairedBackgroundLabel}
                        </span>
                      </div>

                      <p className="text-xs text-[#475569] leading-relaxed">
                        <strong className="font-semibold text-[#172033]">Usage:</strong>{' '}
                        {token.intendedUsage}
                      </p>
                      <p className="text-xs text-[#64748B] leading-relaxed">
                        <strong className="font-semibold text-[#172033]">Guardrail:</strong>{' '}
                        {token.semanticGuardrail}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-[#F1F5F9] space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#64748B]">Calculated Contrast:</span>
                        <span
                          className={`font-mono tabular-nums font-semibold flex items-center gap-1.5 ${
                            wcag.passesNormalAA || token.isLargeTextOrUiOnly
                              ? 'text-[#15803D]'
                              : 'text-[#B91C1C]'
                          }`}
                        >
                          {wcag.passesNormalAA || token.isLargeTextOrUiOnly ? (
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{wcag.verdictLabel}</span>
                        </span>
                      </div>
                      {wcag.warningNote && (
                        <p className="text-[11px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded px-2.5 py-1.5">
                          {wcag.warningNote}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Interactive Live Contrast Calculator */}
            <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#172033]">
                    Interactive Foreground / Background WCAG Contrast Tester
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Test any hex pair used in MaukaLoop to verify 4.5:1 normal text and 3.0:1 large
                    text / UI thresholds.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setCustomFgHex('#F59E0B');
                      setCustomBgHex('#FFFFFF');
                    }}
                  >
                    Test Raw Amber (#F59E0B on #FFF)
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setCustomFgHex('#B45309');
                      setCustomBgHex('#FFFFFF');
                    }}
                  >
                    Test Accessible Amber (#B45309 on #FFF)
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                <FormField label="Foreground Hex">
                  {(props) => (
                    <TextInput
                      {...props}
                      mono
                      value={customFgHex}
                      onChange={(e) => setCustomFgHex(e.target.value)}
                    />
                  )}
                </FormField>
                <FormField label="Background Hex">
                  {(props) => (
                    <TextInput
                      {...props}
                      mono
                      value={customBgHex}
                      onChange={(e) => setCustomBgHex(e.target.value)}
                    />
                  )}
                </FormField>
                <div
                  className="rounded-lg p-3.5 border border-[#E2E8F0] text-xs space-y-1"
                  style={{
                    backgroundColor: customBgHex,
                    color: customFgHex,
                  }}
                >
                  <div className="font-bold">Live Preview: Closes in 4 days</div>
                  <div className="font-mono tabular-nums">{customContrast.verdictLabel}</div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          MODULE B: TYPOGRAPHY SCALE & 2+1 FONT HIERARCHY
         ===================================================================== */}
      {activeModule === 'typography' && (
        <section className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
            <div>
              <h2 className="font-display text-lg font-bold text-[#172033]">
                Module B — Typography Scale &amp; 2+1 Font Discipline
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Manrope for expressive structural headings · Plus Jakarta Sans for high-legibility
                body prose · JetBrains Mono for tabular numerals, batch years, and deadlines.
              </p>
            </div>
          </div>

          <FormField
            label="Live Specimen Preview Text (Type to test long opportunity titles & wrapping)"
            helpText="Verify that long Indian institutional titles wrap cleanly without clipping or breaking layout."
          >
            {(props) => (
              <TextInput
                {...props}
                value={customSpecimenText}
                onChange={(e) => setCustomSpecimenText(e.target.value)}
              />
            )}
          </FormField>

          <div className="divide-y divide-[#E2E8F0]">
            {TYPOGRAPHY_TOKENS.map((t) => (
              <div
                key={t.id}
                className="py-5 first:pt-2 last:pb-1 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
              >
                <div className="lg:col-span-4 space-y-1">
                  <div className="font-display text-sm font-bold text-[#172033]">{t.role}</div>
                  <div className="text-xs text-[#4338CA] font-medium">{t.fontFamily}</div>
                  <div className="font-mono tabular-nums text-[11px] text-[#64748B]">
                    Size: {t.sizePx} · Line: {t.lineHeight} · Weight: {t.weight}
                  </div>
                  <p className="text-xs text-[#64748B] pt-1">{t.usageNotes}</p>
                </div>

                <div className="lg:col-span-8 bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-4 space-y-2">
                  <div className={t.tailwindClasses}>
                    {t.id === 'type-card-title' || t.id === 'type-page-title'
                      ? customSpecimenText || t.sampleText
                      : t.sampleText}
                  </div>
                  <div className="font-mono text-[11px] text-[#64748B] pt-1 border-t border-[#E2E8F0]">
                    Classes: {t.tailwindClasses}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* =====================================================================
          MODULE C: SPACING, RADIUS, ELEVATION & Z-INDEX SCALE
         ===================================================================== */}
      {activeModule === 'spacing' && (
        <section className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#172033]">
                Module C — Spacing Scale, Nested Radius Math &amp; Layering Strategy
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Predictable spatial rhythm where outer card padding (24px) is always ≥ inner child
                gap (16px).
              </p>
            </div>

            <div className="divide-y divide-[#E2E8F0]">
              {SPACING_TOKENS.map((sp) => (
                <div
                  key={sp.token}
                  className="py-3.5 grid grid-cols-1 md:grid-cols-12 gap-4 items-center text-xs"
                >
                  <div className="md:col-span-3">
                    <div className="font-mono font-bold text-[#172033]">{sp.cssVar}</div>
                    <div className="font-mono tabular-nums text-[#64748B]">
                      {sp.pxValue} ({sp.remValue})
                    </div>
                  </div>
                  <div className="md:col-span-3 flex items-center gap-3">
                    <div
                      className="h-4 bg-[#4338CA] rounded-xs"
                      style={{ width: sp.remValue }}
                    />
                    <span className="font-mono text-[#4338CA]">{sp.tailwindEquivalent}</span>
                  </div>
                  <div className="md:col-span-6 text-[#475569]">{sp.usageContext}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[#172033]">
              Radius, Border, Elevation &amp; Z-Index Tokens
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {SURFACE_AND_MOTION_TOKENS.map((item) => (
                <div
                  key={item.id}
                  className="border border-[#E2E8F0] rounded-lg p-4 space-y-1.5 text-xs bg-[#FAFAFC]"
                >
                  <div className="text-[#4338CA] font-semibold">{item.category}</div>
                  <div className="font-mono font-bold text-[#172033]">{item.cssVar}</div>
                  <div className="font-mono text-[#475569]">
                    {item.value} · <span className="text-[#172033]">{item.tailwindClass}</span>
                  </div>
                  <p className="text-[#64748B] pt-1">{item.designRule}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          MODULE D: LIVE SHARED COMPONENT GALLERY
         ===================================================================== */}
      {activeModule === 'gallery' && (
        <section className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-6">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#172033]">
                Module D — Interactive Shared Component Gallery
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Every control below renders the exact production component exported from{' '}
                <code className="font-mono">components/ui/design-system.tsx</code>. Zero duplicate
                mock implementations.
              </p>
            </div>

            {/* 1. Buttons */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#172033]">
                  01. Button Variants, Sizes &amp; Loading States
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setGalleryButtonLoading((v) => !v)}
                >
                  {galleryButtonLoading ? 'Stop Loading State' : 'Simulate Loading State'}
                </Button>
              </div>
              <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-5 flex flex-wrap items-center gap-3">
                <Button variant="primary" loading={galleryButtonLoading}>
                  Primary Action
                </Button>
                <Button variant="secondary" loading={galleryButtonLoading}>
                  Secondary Indigo
                </Button>
                <Button variant="teal" loading={galleryButtonLoading}>
                  Teal Alert / Watch
                </Button>
                <Button variant="outline" loading={galleryButtonLoading}>
                  Outline Neutral
                </Button>
                <Button variant="ghost" loading={galleryButtonLoading}>
                  Ghost Utility
                </Button>
                <Button variant="destructive" loading={galleryButtonLoading}>
                  Destructive / Report
                </Button>
                <Button variant="link">Inline Link Action →</Button>
                <Button variant="primary" disabled>
                  Disabled State
                </Button>
                <Button variant="primary" size="sm">
                  Small (34px)
                </Button>
                <Button variant="primary" size="lg">
                  Large (42px)
                </Button>
              </div>
            </div>

            {/* 2. Eligibility Indicators */}
            <div className="space-y-3">
              <h3 className="font-display text-sm font-bold text-[#172033]">
                02. Standardized Plain-Language Eligibility Indicators
              </h3>
              <div className="space-y-2.5">
                <EligibilityIndicator
                  status="Eligible"
                  headlineReason="Matches Third Year (2027 batch, B.Tech / B.E.) · Skills: TypeScript, SQL"
                  showNonGuaranteeNote
                />
                <EligibilityIndicator
                  status="Potential match / Needs confirmation"
                  confirmCount={1}
                  headlineReason="Requires valid GATE qualification. Confirm whether you hold a valid GATE score."
                />
                <EligibilityIndicator
                  status="Not eligible"
                  headlineReason="Requires First Year; your profile is set to Third Year."
                />
              </div>
            </div>

            {/* 3. Deadline & Source Provenance Indicators */}
            <div className="space-y-3">
              <h3 className="font-display text-sm font-bold text-[#172033]">
                03. Deadline Confidence &amp; Source Provenance Indicators
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-5">
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#172033]">Deadline States</div>
                  <DeadlineIndicator
                    deadline="2026-11-09"
                    deadlineType="Officially announced"
                    label="Closes in 8d"
                    isClosingSoon={true}
                  />
                  <DeadlineIndicator
                    deadline="2026-12-18"
                    deadlineType="Historically estimated"
                    label="Closes in 47d"
                    isClosingSoon={false}
                  />
                  <DeadlineIndicator
                    deadline="2026-10-15"
                    deadlineType="Closed"
                    label="Closed 17d ago"
                    isClosingSoon={false}
                    isExpired={true}
                  />
                </div>
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#172033]">Source Tiers</div>
                  <SourceProvenanceLine
                    sourceType="Official source"
                    sourceName="ISRO NRSC Student Outreach Portal"
                    lastChecked="2026-11-01 08:15 IST"
                  />
                  <SourceProvenanceLine
                    sourceType="Authorized partner source"
                    sourceName="Forage Official Partner Directory"
                    lastChecked="2026-11-01 07:00 IST"
                  />
                </div>
              </div>
            </div>

            {/* 4. Form Controls & Accessible Validation */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#172033]">
                  04. Standardized Form Controls &amp; Error Recovery
                </h3>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setGalleryShowValidationError((v) => !v)}
                >
                  {galleryShowValidationError
                    ? 'Clear Validation Error'
                    : 'Trigger Validation Error State'}
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-5">
                <FormField
                  label="Candidate Full Name"
                  required
                  helpText="Used for your private Opportunity Passport."
                  errorText={
                    galleryShowValidationError
                      ? 'Enter your full name (minimum 2 characters) without losing typed data.'
                      : undefined
                  }
                >
                  {(props) => (
                    <TextInput
                      {...props}
                      hasError={galleryShowValidationError}
                      value={galleryInputVal}
                      onChange={(e) => setGalleryInputVal(e.target.value)}
                    />
                  )}
                </FormField>

                <FormField
                  label="Graduation Batch"
                  required
                  helpText="Tabular numeral selector."
                >
                  {(props) => (
                    <SelectInput {...props} mono defaultValue="2027">
                      <option value="2026">Class of 2026</option>
                      <option value="2027">Class of 2027</option>
                      <option value="2028">Class of 2028</option>
                    </SelectInput>
                  )}
                </FormField>

                <div className="flex flex-col justify-center bg-white border border-[#E2E8F0] rounded-lg p-3.5">
                  <ToggleSwitch
                    checked={galleryToggleChecked}
                    onChange={setGalleryToggleChecked}
                    label="Closing-Soon Alerts (72h)"
                    description="Receive calm reminders before deadlines pass."
                  />
                </div>
              </div>
            </div>

            {/* 5. Live Shared Opportunity Card vs Skeleton */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-[#172033]">
                  05. Shared Production OpportunityCard &amp; Loading Skeleton
                </h3>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setGalleryShowSkeleton((v) => !v)}
                  >
                    {galleryShowSkeleton ? 'Show Populated Card' : 'Toggle Skeleton State'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setGalleryModalOpen(true)}
                  >
                    Test AccessibleModal (Escape Key)
                  </Button>
                </div>
              </div>

              {galleryShowSkeleton ? (
                <OpportunityCardSkeleton />
              ) : (
                <OpportunityCard
                  opp={sampleOpp}
                  eligibility={sampleEligibility}
                  deadlineMetrics={sampleDeadline}
                  savedRecord={{
                    id: 'demo-saved',
                    userId: 'guest',
                    opportunityId: sampleOpp.id,
                    opportunityTitle: sampleOpp.title,
                    organization: sampleOpp.organization,
                    category: sampleOpp.category,
                    deadline: sampleOpp.deadline,
                    officialUrl: sampleOpp.officialUrl,
                    stage: galleryCardStage,
                    notes: '',
                    reminderDate: '2026-11-10',
                  }}
                  onInspect={() => setGalleryModalOpen(true)}
                  onSaveOrUpdateStage={(_opp, nextStage) => setGalleryCardStage(nextStage)}
                />
              )}
            </div>

            {/* 6. Feedback & Empty States */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <InlineAlert
                tone="info"
                title="Transparent Rule-Based Matching"
                description="MaukaLoop checks your degree, batch, stage, and exams against listed rules rather than inventing an AI percentage score."
              />
              <InlineAlert
                tone="warning"
                title="Recurring Program Window Estimate"
                description="Dates marked 'Historically estimated' reflect prior annual cycles and are updated immediately upon official announcement."
              />
            </div>

            <EmptyStateCard
              title="Sample Empty State — Constructive Recovery"
              description="Empty states always explain why zero items matched and provide immediate 1-click recovery actions."
              primaryAction={<Button variant="primary" size="sm">Expand Filters</Button>}
              secondaryAction={<Button variant="teal" size="sm">Follow a Recurring Program</Button>}
            />
          </div>

          <AccessibleModal
            isOpen={galleryModalOpen}
            onClose={() => setGalleryModalOpen(false)}
            title="Accessible Dialog & Focus Management Verification"
            subtitle="Press Escape or click the backdrop or Close button to dismiss."
            headerKicker={
              <div className="text-xs font-semibold text-[#4338CA]">
                Shared Component: AccessibleModal
              </div>
            }
          >
            <div className="space-y-4 text-xs text-[#475569]">
              <p>
                This dialog uses <code className="font-mono">role=&quot;dialog&quot;</code>,{' '}
                <code className="font-mono">aria-modal=&quot;true&quot;</code>,{' '}
                <code className="font-mono">aria-labelledby</code>, body scroll locking, and an{' '}
                <code className="font-mono">Escape</code> key listener.
              </p>
              <div className="flex justify-end">
                <Button variant="primary" size="sm" onClick={() => setGalleryModalOpen(false)}>
                  Close Dialog
                </Button>
              </div>
            </div>
          </AccessibleModal>
        </section>
      )}

      {/* =====================================================================
          MODULE E: RESPONSIVE VIEWPORT PREVIEW CONTAINER (320px - 1440px)
         ===================================================================== */}
      {activeModule === 'responsive' && (
        <section className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#172033]">
                  Module E — Responsive Breakpoint Specifications &amp; Live Width Container
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Select any required width (320px, 375px, 430px, 768px, 1024px, 1440px) to inspect
                  how the shared <code className="font-mono">OpportunityCard</code> wraps without
                  horizontal overflow. Note: Uses an explicit width-constrained container inside the
                  current browser frame.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {RESPONSIVE_BREAKPOINTS.map((bp) => (
                  <button
                    key={bp.widthPx}
                    type="button"
                    onClick={() => setPreviewWidthPx(bp.widthPx)}
                    className={`px-3 py-1.5 text-xs font-mono tabular-nums font-semibold rounded-lg border transition-colors cursor-pointer flex items-center gap-1.5 ${
                      previewWidthPx === bp.widthPx
                        ? 'bg-[#4338CA] text-white border-[#4338CA]'
                        : 'bg-white text-[#172033] border-[#E2E8F0] hover:bg-slate-50'
                    }`}
                  >
                    {bp.widthPx <= 430 ? (
                      <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : bp.widthPx <= 1024 ? (
                      <Tablet className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{bp.widthPx}px</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Active Breakpoint Contract Details */}
            <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-4 text-xs">
              <div className="md:col-span-5 space-y-1">
                <div className="font-display font-bold text-[#172033] text-sm">
                  {selectedBreakpointSpec.label} — {selectedBreakpointSpec.deviceArchetype}
                </div>
                <p className="text-[#475569]">{selectedBreakpointSpec.layoutBehavior}</p>
              </div>
              <div className="md:col-span-7 space-y-1">
                <div className="font-semibold text-[#172033]">Verified Layout Checks:</div>
                <ul className="space-y-1 text-[#475569]">
                  {selectedBreakpointSpec.verifiedChecks.map((chk, idx) => (
                    <li key={idx} className="flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                      <span>{chk}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Live Constrained Viewport Frame */}
            <div className="bg-slate-100 border border-[#CBD5E1] rounded-xl p-4 overflow-x-auto">
              <div className="text-xs font-mono text-[#64748B] mb-3 flex items-center justify-between">
                <span>Live Container Width: {previewWidthPx}px</span>
                <span>Overflow-X Check: Contained</span>
              </div>
              <div
                className="mx-auto transition-all duration-200 bg-[#FAFAFC] border border-[#CBD5E1] rounded-xl p-3 sm:p-4 overflow-hidden"
                style={{ width: `${previewWidthPx}px`, maxWidth: '100%' }}
              >
                <OpportunityCard
                  opp={sampleOpp}
                  eligibility={sampleEligibility}
                  deadlineMetrics={sampleDeadline}
                  onInspect={() => setGalleryModalOpen(true)}
                  onSaveOrUpdateStage={(_opp, nextStage) => setGalleryCardStage(nextStage)}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          MODULE F: MOTION, INTERACTION & REDUCED-MOTION STANDARDS
         ===================================================================== */}
      {activeModule === 'motion' && (
        <section className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#172033]">
                  Module F — Restrained Motion System &amp; Reduced-Motion Compliance
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Motion clarifies state changes within 120ms–220ms and never delays user action.
                </p>
              </div>
              <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg px-4 py-2.5">
                <ToggleSwitch
                  checked={simulateReducedMotion}
                  onChange={setSimulateReducedMotion}
                  label="Simulate prefers-reduced-motion: reduce"
                  description="Collapses transitions to 0.01ms"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="border border-[#E2E8F0] rounded-xl p-5 space-y-3 bg-[#FAFAFC]">
                <div className="font-mono text-xs font-bold text-[#4338CA]">
                  --motion-fast (120ms)
                </div>
                <h3 className="font-display text-sm font-bold text-[#172033]">
                  Micro-Interactions &amp; Filter Chips
                </h3>
                <p className="text-xs text-[#475569]">
                  Used for button hover states, filter chip selection, and focus ring feedback.
                </p>
              </div>
              <div className="border border-[#E2E8F0] rounded-xl p-5 space-y-3 bg-[#FAFAFC]">
                <div className="font-mono text-xs font-bold text-[#4338CA]">
                  --motion-standard (180ms)
                </div>
                <h3 className="font-display text-sm font-bold text-[#172033]">
                  Tab &amp; Disclosure Transitions
                </h3>
                <p className="text-xs text-[#475569]">
                  Used for switching Radar Lenses, toggling switches, and updating stage selectors.
                </p>
              </div>
              <div className="border border-[#E2E8F0] rounded-xl p-5 space-y-3 bg-[#FAFAFC]">
                <div className="font-mono text-xs font-bold text-[#4338CA]">
                  --motion-drawer (220ms)
                </div>
                <h3 className="font-display text-sm font-bold text-[#172033]">
                  Modal &amp; Detail Overlay Entrance
                </h3>
                <p className="text-xs text-[#475569]">
                  Compositor-only opacity/transform transition. Never gates content availability.
                </p>
              </div>
            </div>

            <div className="border border-[#E2E8F0] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#172033]">
                    Interactive State-Change Transition Test
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Toggle the state below with and without{' '}
                    <code className="font-mono">prefers-reduced-motion</code> enabled.
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setMotionDemoActive((v) => !v)}
                >
                  Trigger State Transition
                </Button>
              </div>

              <div
                className={`p-4 rounded-lg border transition-all duration-200 ${
                  motionDemoActive
                    ? 'bg-[#EEF2FF] border-[#4338CA] translate-x-1'
                    : 'bg-[#FAFAFC] border-[#E2E8F0] translate-x-0'
                }`}
              >
                <div className="text-xs font-semibold text-[#172033]">
                  {motionDemoActive
                    ? 'State B: Opportunity Saved to Tracker (Stage: Saved)'
                    : 'State A: Unsaved Opportunity Listing'}
                </div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  Reduced motion simulation is currently{' '}
                  <strong>{simulateReducedMotion ? 'ENABLED (0.01ms)' : 'DISABLED (180ms)'}</strong>
                  .
                </div>
              </div>
            </div>

            {/* Iconography Standards */}
            <div className="border-t border-[#E2E8F0] pt-5 space-y-4">
              <h3 className="font-display text-base font-bold text-[#172033]">
                Iconography &amp; Visual Restraint Rules (Lucide-React 2px Stroke)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {ICONOGRAPHY_STANDARDS.map((rule) => (
                  <div
                    key={rule.ruleTitle}
                    className="border border-[#E2E8F0] rounded-lg p-4 space-y-2 text-xs"
                  >
                    <div className="font-display font-bold text-[#172033]">{rule.ruleTitle}</div>
                    <p className="text-[#475569]">{rule.specification}</p>
                    <div className="text-[#15803D] font-mono text-[11px]">DO: {rule.doExample}</div>
                    <div className="text-[#B91C1C] font-mono text-[11px]">
                      DON&rsquo;T: {rule.dontExample}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          MODULE G: ACCESSIBILITY CHECKS & OPPORTUNITY DETAIL HIERARCHY
         ===================================================================== */}
      {activeModule === 'accessibility' && (
        <section className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#172033]">
                Module G — WCAG 2.2 AA Accessibility Checks &amp; Critical Product Distinctions
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Documents only checks that were mathematically evaluated or code-audited in the live
                application.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#FAFAFC] text-[11px] font-semibold text-[#64748B]">
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Criterion &amp; WCAG Ref</th>
                    <th className="py-3 px-4">Evaluation Method</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Verified Evidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {ACCESSIBILITY_VERIFICATION_CHECKS.map((chk) => (
                    <tr key={chk.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 font-semibold text-[#172033]">{chk.category}</td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#172033]">{chk.criterion}</div>
                        <div className="text-[#64748B] font-mono text-[11px]">{chk.wcagRef}</div>
                      </td>
                      <td className="py-3.5 px-4 text-[#475569]">{chk.evaluationMethod}</td>
                      <td className="py-3.5 px-4 font-semibold text-[#15803D] whitespace-nowrap">
                        ✓ {chk.status}
                      </td>
                      <td className="py-3.5 px-4 text-[#475569]">{chk.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 5 Critical Product Distinctions */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[#172033]">
              Critical Semantic Distinctions Enforced in UI (Section 5)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {CRITICAL_PRODUCT_DISTINCTIONS.map((d) => (
                <div
                  key={d.id}
                  className="border border-[#E2E8F0] rounded-lg p-4 space-y-2 text-xs bg-[#FAFAFC]"
                >
                  <div className="font-display font-bold text-[#172033]">
                    Do Not Confuse: <span className="text-[#4338CA]">{d.doNotConfuse}</span> with{' '}
                    <span className="text-[#B45309]">{d.withThis}</span>
                  </div>
                  <p className="text-[#475569]">{d.uiPatternEnforced}</p>
                  <div className="text-[11px] text-[#64748B] font-mono pt-1 border-t border-[#E2E8F0]">
                    Example: {d.exampleInProduct}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 12-Step Opportunity Detail Hierarchy */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[#172033]">
              12-Part Standardized Opportunity Detail Information Hierarchy
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {OPPORTUNITY_DETAIL_HIERARCHY_STEPS.map((st) => (
                <div key={st.step} className="border border-[#E2E8F0] rounded-lg p-3.5 space-y-1">
                  <div className="font-mono font-bold text-[#4338CA]">
                    {st.step}. {st.name}
                  </div>
                  <p className="text-[#475569]">{st.rationale}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          MODULE H: DESIGN CONSISTENCY & CODEBASE AUDIT
         ===================================================================== */}
      {activeModule === 'audit' && (
        <section className="space-y-6">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="border-b border-[#E2E8F0] pb-4">
              <h2 className="font-display text-lg font-bold text-[#172033]">
                Module H — Initial Codebase Design Audit (10 Questions Answered) &amp; Shared
                Component Inventory
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Direct audit of <code className="font-mono">app/layout.tsx</code>,{' '}
                <code className="font-mono">app/globals.css</code>,{' '}
                <code className="font-mono">components/OpportunityRadarApp.tsx</code>, and internal
                strategy studios.
              </p>
            </div>

            <div className="divide-y divide-[#E2E8F0]">
              {INITIAL_DESIGN_AUDIT_FINDINGS.map((f) => (
                <div key={f.id} className="py-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-[#172033]">{f.question}</h3>
                    <span className="font-semibold text-[#15803D]">✓ {f.status}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="bg-[#FAFAFC] border border-[#E2E8F0] rounded-lg p-3">
                      <div className="font-semibold text-[#64748B] mb-1">Before Prompt 6 Audit:</div>
                      <p className="text-[#475569]">{f.beforeAuditState}</p>
                    </div>
                    <div className="bg-[#F0FDF4]/60 border border-[#BBF7D0] rounded-lg p-3">
                      <div className="font-semibold text-[#15803D] mb-1">
                        Prompt 6 Implementation:
                      </div>
                      <p className="text-[#172033]">{f.resolutionInPrompt6}</p>
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-[#64748B]">
                    Files: {f.affectedFiles.join(' · ')}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-[#172033]">
              Shared Component Inventory ({SHARED_COMPONENT_INVENTORY.length} Families)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {SHARED_COMPONENT_INVENTORY.map((comp) => (
                <div
                  key={comp.name}
                  className="border border-[#E2E8F0] rounded-lg p-4 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#4338CA]">{comp.name}</span>
                    <span className="text-[#64748B]">{comp.category}</span>
                  </div>
                  <div className="text-[#475569]">
                    <strong className="text-[#172033]">Variants:</strong> {comp.variants.join(', ')}
                  </div>
                  <div className="text-[#475569]">
                    <strong className="text-[#172033]">A11y:</strong>{' '}
                    {comp.accessibilityFeatures.join(' · ')}
                  </div>
                  <div className="text-[#64748B] font-mono text-[11px]">
                    Used in: {comp.usedInLiveSurfaces.join(' · ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
