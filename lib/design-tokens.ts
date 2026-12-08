/**
 * MaukaLoop — Production Design Token System & WCAG 2.2 Contrast Calculator
 * Connected directly to CSS Custom Properties in `app/globals.css`.
 */

export type TokenCategory =
  | 'Brand'
  | 'Backgrounds & Surfaces'
  | 'Typography & Text'
  | 'Borders & Focus'
  | 'Feedback States'
  | 'Opportunity Semantics';

export interface ColorTokenSpec {
  id: string;
  cssVar: string;
  name: string;
  category: TokenCategory;
  hex: string;
  pairedBackgroundHex: string;
  pairedBackgroundLabel: string;
  intendedUsage: string;
  semanticGuardrail: string;
  isLargeTextOrUiOnly?: boolean;
}

/**
 * Parses a 6-digit hex color (#RRGGBB) into [R, G, B] 0-255 values.
 */
function parseHexToRgb(hex: string): [number, number, number] | null {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(cleaned)) return null;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return [r, g, b];
}

/**
 * Computes WCAG 2.x relative luminance for an sRGB color.
 */
export function computeRelativeLuminance(hex: string): number | null {
  const rgb = parseHexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((channel) => {
    const sRGB = channel / 255;
    return sRGB <= 0.03928 ? sRGB / 12.92 : Math.pow((sRGB + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Computes exact WCAG contrast ratio (1.00 to 21.00) between two hex colors.
 */
export function computeContrastRatio(foregroundHex: string, backgroundHex: string): number | null {
  const l1 = computeRelativeLuminance(foregroundHex);
  const l2 = computeRelativeLuminance(backgroundHex);
  if (l1 === null || l2 === null) return null;
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export interface WcagContrastAssessment {
  ratio: number | null;
  passesNormalAA: boolean; // >= 4.5:1
  passesLargeAA: boolean;  // >= 3.0:1
  passesNormalAAA: boolean; // >= 7.0:1
  verdictLabel: string;
  warningNote?: string;
}

export function evaluateWcagCompliance(
  foregroundHex: string,
  backgroundHex: string,
  isLargeTextOrUiOnly = false
): WcagContrastAssessment {
  const ratio = computeContrastRatio(foregroundHex, backgroundHex);
  if (ratio === null) {
    return {
      ratio: null,
      passesNormalAA: false,
      passesLargeAA: false,
      passesNormalAAA: false,
      verdictLabel: 'Not calculable (composited/alpha token)',
    };
  }

  const passesNormalAA = ratio >= 4.5;
  const passesLargeAA = ratio >= 3.0;
  const passesNormalAAA = ratio >= 7.0;

  if (passesNormalAAA) {
    return {
      ratio,
      passesNormalAA,
      passesLargeAA,
      passesNormalAAA,
      verdictLabel: `${ratio}:1 · WCAG AAA Pass`,
    };
  }
  if (passesNormalAA) {
    return {
      ratio,
      passesNormalAA,
      passesLargeAA,
      passesNormalAAA,
      verdictLabel: `${ratio}:1 · WCAG AA Pass (Normal & Large Text)`,
    };
  }
  if (passesLargeAA && isLargeTextOrUiOnly) {
    return {
      ratio,
      passesNormalAA,
      passesLargeAA,
      passesNormalAAA,
      verdictLabel: `${ratio}:1 · WCAG AA UI / Large Text Pass`,
      warningNote: 'Approved for 3:1 UI borders/icons or ≥18pt bold text; do not use for 12px–14px body copy.',
    };
  }

  return {
    ratio,
    passesNormalAA,
    passesLargeAA,
    passesNormalAAA,
    verdictLabel: `${ratio}:1 · Fails WCAG AA Text (< 4.5:1)`,
    warningNote:
      'Inaccessible for body/label text on light surfaces. Pair with accessible dark text token (#B45309 or #172033) instead.',
  };
}

export const COLOR_TOKENS: ColorTokenSpec[] = [
  // 1. BRAND
  {
    id: 'brand-primary',
    cssVar: '--color-primary',
    name: 'Deep Indigo (Primary)',
    category: 'Brand',
    hex: '#4338CA',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: 'Primary CTA buttons, active navigation indicator, selected filter states, and interactive links.',
    semanticGuardrail: 'Concentrate within the 10% accent budget. Never stack multiple competing primary buttons in the same card.',
  },
  {
    id: 'brand-primary-hover',
    cssVar: '--color-primary-hover',
    name: 'Dark Indigo (Primary Hover)',
    category: 'Brand',
    hex: '#3730A3',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: 'Hover and focus-active state for primary buttons and interactive links.',
    semanticGuardrail: 'Provides deeper tactile contrast on hover.',
  },
  {
    id: 'brand-primary-active',
    cssVar: '--color-primary-active',
    name: 'Deepest Indigo (Primary Active)',
    category: 'Brand',
    hex: '#312E81',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: 'Pressed state for primary action controls.',
    semanticGuardrail: 'Used for active press feedback.',
  },
  {
    id: 'brand-secondary',
    cssVar: '--color-secondary',
    name: 'Verification Teal (Secondary)',
    category: 'Brand',
    hex: '#0F766E',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: 'Secondary actions, source-checked provenance icons, and recurring Program Watch guidance.',
    semanticGuardrail: 'Indicates source provenance and helpful preparation steps; never implies an official government endorsement seal.',
  },
  {
    id: 'brand-surface-accent',
    cssVar: '--color-accent-info',
    name: 'Soft Blue SurfaceTint',
    category: 'Brand',
    hex: '#1E3A8A',
    pairedBackgroundHex: '#DBEAFE',
    pairedBackgroundLabel: 'Soft Blue Tint (#DBEAFE)',
    intendedUsage: 'Selected filter chip backgrounds and active tracker stage highlights paired with dark indigo text.',
    semanticGuardrail: 'Always pair #DBEAFE surface with #1E3A8A or #4338CA text, never white text.',
  },

  // 2. BACKGROUNDS & SURFACES
  {
    id: 'bg-page',
    cssVar: '--color-bg-page',
    name: 'Soft Cool Alabaster (Page Canvas)',
    category: 'Backgrounds & Surfaces',
    hex: '#172033',
    pairedBackgroundHex: '#FAFAFC',
    pairedBackgroundLabel: 'Page Canvas (#FAFAFC)',
    intendedUsage: '60% dominant neutral application background reducing glare during long student reading sessions.',
    semanticGuardrail: 'Keep clean and unpatterned; no decorative meshes or floating background orbs.',
  },
  {
    id: 'surface-card',
    cssVar: '--color-surface-card',
    name: 'Pure White (Card & Drawer Surface)',
    category: 'Backgrounds & Surfaces',
    hex: '#172033',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'Card Surface (#FFFFFF)',
    intendedUsage: 'Opportunity cards, filter sidebar, Passport form containers, and detail drawer.',
    semanticGuardrail: 'Single-elevation depth: separate from #FAFAFC canvas via 1px #E2E8F0 border, not nested drop-shadow cards.',
  },
  {
    id: 'surface-inverse',
    cssVar: '--color-surface-inverse',
    name: 'Deep Slate Surface (Inverse / Selected)',
    category: 'Backgrounds & Surfaces',
    hex: '#FFFFFF',
    pairedBackgroundHex: '#172033',
    pairedBackgroundLabel: 'Deep Slate (#172033)',
    intendedUsage: 'Toast feedback banner and selected Collection pathway card.',
    semanticGuardrail: 'Pair exclusively with #FFFFFF primary text and #CBD5E1 secondary text.',
  },

  // 3. TYPOGRAPHY & TEXT
  {
    id: 'text-primary',
    cssVar: '--color-text-primary',
    name: 'Deep Slate (Primary Text)',
    category: 'Typography & Text',
    hex: '#172033',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: 'Headings, opportunity titles, organization names, and primary body copy.',
    semanticGuardrail: 'Exceeds WCAG AAA (16.4:1 on white) for effortless readability on low-brightness mobile screens.',
  },
  {
    id: 'text-secondary',
    cssVar: '--color-text-secondary',
    name: 'Slate 600 (Secondary Body Text)',
    category: 'Typography & Text',
    hex: '#475569',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: 'Opportunity summaries, eligibility clause explanations, and form help text.',
    semanticGuardrail: 'Use for multi-line descriptions where #64748B on tinted backgrounds may dip near 4.5:1.',
  },
  {
    id: 'text-muted',
    cssVar: '--color-text-muted',
    name: 'Slate 500 (Unboxed Metadata & Captions)',
    category: 'Typography & Text',
    hex: '#64748B',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: 'Unboxed metadata separators (·), timestamps, location labels, and secondary captions on white surfaces.',
    semanticGuardrail: 'Passes WCAG AA (4.76:1) on #FFFFFF. On darker tinted surfaces (#F1F5F9), prefer #475569.',
  },

  // 4. BORDERS & FOCUS
  {
    id: 'border-default',
    cssVar: '--color-border-default',
    name: 'Light Slate Hairline (Default Border)',
    category: 'Borders & Focus',
    hex: '#E2E8F0',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: '1px structural card borders, table row dividers, and modal header separators.',
    semanticGuardrail: 'Structural divider only; interactive inputs upgrade border to #CBD5E1 or #4338CA on focus.',
    isLargeTextOrUiOnly: true,
  },
  {
    id: 'focus-ring',
    cssVar: '--color-focus-ring',
    name: 'Focus Ring Outline',
    category: 'Borders & Focus',
    hex: '#4338CA',
    pairedBackgroundHex: '#FAFAFC',
    pairedBackgroundLabel: 'Page Canvas (#FAFAFC)',
    intendedUsage: '2px solid keyboard focus-visible outline with 2px offset across all interactive elements.',
    semanticGuardrail: 'Never suppress native focus outlines without rendering this 2px high-contrast ring.',
  },

  // 5. FEEDBACK & OPPORTUNITY-SPECIFIC SEMANTICS
  {
    id: 'opp-eligible',
    cssVar: '--color-success',
    name: 'Eligible Status Green',
    category: 'Opportunity Semantics',
    hex: '#15803D',
    pairedBackgroundHex: '#F0FDF4',
    pairedBackgroundLabel: 'Success Surface (#F0FDF4)',
    intendedUsage: '"Eligible based on your profile" indicator, passed rule checks, and published verification status.',
    semanticGuardrail: 'Always pair with CheckCircle2 icon + explicit text label. Clarify it reflects profile match, not guaranteed selection.',
  },
  {
    id: 'opp-warning-accessible-text',
    cssVar: '--color-warning-text',
    name: 'Accessible Amber Text (Closing Soon / Check Requirement)',
    category: 'Opportunity Semantics',
    hex: '#B45309',
    pairedBackgroundHex: '#FFFBEB',
    pairedBackgroundLabel: 'Warm Amber Tint (#FFFBEB)',
    intendedUsage: '"Check one requirement" / "Potential match" text and "Closes in Xd" countdown labels.',
    semanticGuardrail: 'Replaces raw #F59E0B for text so contrast reaches 4.79:1 on #FFFBEB and 5.02:1 on #FFFFFF (WCAG AA Pass).',
  },
  {
    id: 'opp-warning-raw-amber-audit',
    cssVar: '--color-warning-accent',
    name: 'Raw Brand Amber (Icon / Graphical Accent Only)',
    category: 'Feedback States',
    hex: '#F59E0B',
    pairedBackgroundHex: '#FFFFFF',
    pairedBackgroundLabel: 'White Card (#FFFFFF)',
    intendedUsage: 'Non-text warning icons (AlertTriangle, Clock) paired alongside #B45309 text.',
    semanticGuardrail: 'AUDIT WARNING: Raw #F59E0B is 2.15:1 on white. Prohibited for standalone text labels.',
  },
  {
    id: 'opp-not-eligible-error',
    cssVar: '--color-error',
    name: 'Muted Crimson (Not Eligible / Expired / Issue Report)',
    category: 'Opportunity Semantics',
    hex: '#B91C1C',
    pairedBackgroundHex: '#FEF2F2',
    pairedBackgroundLabel: 'Error Surface (#FEF2F2)',
    intendedUsage: '"Not eligible based on the listed criteria", "Deadline passed", and genuine form validation errors.',
    semanticGuardrail: 'Never use crimson as a decorative brand accent or to create fake FOMO alarm on open listings.',
  },
];

export interface TypographyTokenSpec {
  id: string;
  role: string;
  fontFamily: 'Manrope (Display)' | 'Plus Jakarta Sans (Body)' | 'JetBrains Mono (Tabular)';
  tailwindClasses: string;
  sizePx: string;
  lineHeight: string;
  weight: string;
  letterSpacing: string;
  usageNotes: string;
  sampleText: string;
}

export const TYPOGRAPHY_TOKENS: TypographyTokenSpec[] = [
  {
    id: 'type-display',
    role: 'Display Hero Headline',
    fontFamily: 'Manrope (Display)',
    tailwindClasses: 'font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#172033]',
    sizePx: '30px mobile / 48px desktop',
    lineHeight: '1.15',
    weight: '700 (Bold)',
    letterSpacing: '-0.025em',
    usageNotes: 'Used once per primary landing viewport with text-wrap: balance. Never all-caps.',
    sampleText: 'Discover opportunities before they pass you by.',
  },
  {
    id: 'type-page-title',
    role: 'Page / Studio Title (H1)',
    fontFamily: 'Manrope (Display)',
    tailwindClasses: 'font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#172033]',
    sizePx: '24px mobile / 30px desktop',
    lineHeight: '1.2',
    weight: '700 (Bold)',
    letterSpacing: '-0.02em',
    usageNotes: 'Primary header for Collections, Application Tracker, Opportunity Passport, and Governance Studios.',
    sampleText: 'Curated pathways by academic stage and graduation batch',
  },
  {
    id: 'type-section-title',
    role: 'Section Title (H2)',
    fontFamily: 'Manrope (Display)',
    tailwindClasses: 'font-display text-lg sm:text-xl font-bold text-[#172033]',
    sizePx: '18px mobile / 20px desktop',
    lineHeight: '1.3',
    weight: '700 (Bold)',
    letterSpacing: '-0.015em',
    usageNotes: 'Major section dividers such as Program Watch, Eligibility Breakdown, and Verification Queue.',
    sampleText: '01. Academic & Degree Credentials',
  },
  {
    id: 'type-card-title',
    role: 'Opportunity Card Title (H2/H3)',
    fontFamily: 'Manrope (Display)',
    tailwindClasses: 'font-display text-lg sm:text-xl font-bold text-[#172033] leading-snug',
    sizePx: '18px mobile / 20px desktop',
    lineHeight: '1.35',
    weight: '700 (Bold)',
    letterSpacing: '-0.01em',
    usageNotes: 'Wraps cleanly on narrow 320px viewports without truncation or fixed-height clipping.',
    sampleText: 'Product Engineering Winter Internship (2027 Batch)',
  },
  {
    id: 'type-body-default',
    role: 'Body Copy (Primary)',
    fontFamily: 'Plus Jakarta Sans (Body)',
    tailwindClasses: 'font-sans text-sm sm:text-base text-[#475569] leading-relaxed',
    sizePx: '14px mobile / 16px desktop',
    lineHeight: '1.6',
    weight: '400 (Regular)',
    letterSpacing: '0em',
    usageNotes: 'Opportunity summaries, selection process descriptions, and studio guidance.',
    sampleText: 'Six-month winter engineering internship working on high-throughput payment primitives and distributed ledger services.',
  },
  {
    id: 'type-body-secondary',
    role: 'Eligibility Clause & Supporting Text',
    fontFamily: 'Plus Jakarta Sans (Body)',
    tailwindClasses: 'font-sans text-xs sm:text-sm text-[#172033] leading-relaxed',
    sizePx: '12px–14px',
    lineHeight: '1.5',
    weight: '500 (Medium)',
    letterSpacing: '0em',
    usageNotes: 'Rule-by-rule eligibility explanations. Kept at ≥12px with high-contrast #172033 text so critical caveats are never hidden in tiny fine print.',
    sampleText: 'Eligible based on your profile: Matches Third Year (2027 batch, B.Tech / B.E.) · Skills: TypeScript, SQL',
  },
  {
    id: 'type-field-label',
    role: 'Form Field Label',
    fontFamily: 'Plus Jakarta Sans (Body)',
    tailwindClasses: 'font-sans text-xs font-semibold text-[#172033]',
    sizePx: '12px',
    lineHeight: '1.4',
    weight: '600 (SemiBold)',
    letterSpacing: '0em',
    usageNotes: 'Programmatically associated with every input/select control via htmlFor.',
    sampleText: 'Current Academic Stage *',
  },
  {
    id: 'type-caption-meta',
    role: 'Unboxed Metadata & Provenance Line',
    fontFamily: 'Plus Jakarta Sans (Body)',
    tailwindClasses: 'font-sans text-xs text-[#64748B]',
    sizePx: '12px',
    lineHeight: '1.4',
    weight: '500 (Medium)',
    letterSpacing: '0em',
    usageNotes: 'Follows Zero-Pill Discipline: inline text separated by middots (·) rather than bordered capsule tags.',
    sampleText: 'Internships · Razorpay · Bengaluru, Karnataka · Hybrid · Official source',
  },
  {
    id: 'type-button',
    role: 'Button & Action Control Label',
    fontFamily: 'Plus Jakarta Sans (Body)',
    tailwindClasses: 'font-sans text-xs font-semibold whitespace-nowrap',
    sizePx: '12px',
    lineHeight: '1.25',
    weight: '600 (SemiBold)',
    letterSpacing: '0.005em',
    usageNotes: 'Single-line action labels using plain, direct verbs ("Save & Track", "Official Portal", "Reset Filters").',
    sampleText: 'Continue to Official Application ↗',
  },
  {
    id: 'type-numeric-metric',
    role: 'Numeric Metric & Batch Year',
    fontFamily: 'JetBrains Mono (Tabular)',
    tailwindClasses: 'font-mono tabular-nums text-lg font-bold text-[#172033]',
    sizePx: '18px',
    lineHeight: '1.25',
    weight: '700 (Bold)',
    letterSpacing: '-0.02em',
    usageNotes: 'Used for batch years (2027), compensation amounts (INR 65,000 / month), and live eligibility counts.',
    sampleText: 'INR 65,000 / month · Batch of 2027',
  },
  {
    id: 'type-deadline',
    role: 'Deadline & Urgency Timestamp',
    fontFamily: 'JetBrains Mono (Tabular)',
    tailwindClasses: 'font-mono tabular-nums text-xs font-semibold text-[#B45309]',
    sizePx: '12px',
    lineHeight: '1.35',
    weight: '600 (SemiBold)',
    letterSpacing: '0em',
    usageNotes: 'Pairs relative countdown ("Closes in 8d") with exact ISO date ("2026-11-09") and confidence type ("Officially announced").',
    sampleText: 'Closes in 8d · 2026-11-09 (Officially announced)',
  },
];

export interface SpacingTokenSpec {
  token: string;
  cssVar: string;
  remValue: string;
  pxValue: string;
  tailwindEquivalent: string;
  usageContext: string;
}

export const SPACING_TOKENS: SpacingTokenSpec[] = [
  {
    token: 'space-inline-xs',
    cssVar: '--space-inline-xs',
    remValue: '0.375rem',
    pxValue: '6px',
    tailwindEquivalent: 'gap-1.5',
    usageContext: 'Inline separation between middot (·) metadata items and icon-to-badge labels.',
  },
  {
    token: 'space-icon-gap',
    cssVar: '--space-icon-gap',
    remValue: '0.5rem',
    pxValue: '8px',
    tailwindEquivalent: 'gap-2',
    usageContext: 'Standard spacing between a 14px/16px Lucide icon and its accompanying text label.',
  },
  {
    token: 'space-field-gap',
    cssVar: '--space-field-gap',
    remValue: '1rem',
    pxValue: '16px',
    tailwindEquivalent: 'gap-4 / space-y-4',
    usageContext: 'Vertical and horizontal spacing between form fields in Opportunity Passport and Submit modals.',
  },
  {
    token: 'space-card-padding',
    cssVar: '--space-card-padding',
    remValue: '1.5rem',
    pxValue: '24px',
    tailwindEquivalent: 'p-5 sm:p-6',
    usageContext: 'Outer padding for Opportunity Cards and workspace containers (always >= inner child gap of 16px).',
  },
  {
    token: 'space-section-gap',
    cssVar: '--space-section-gap',
    remValue: '2rem',
    pxValue: '32px',
    tailwindEquivalent: 'space-y-8 / gap-8',
    usageContext: 'Major vertical rhythm between the Hero bar, Filter bar, and Opportunity Radar feed.',
  },
  {
    token: 'space-page-gutter',
    cssVar: '--space-page-gutter',
    remValue: '1.5rem',
    pxValue: '16px mobile / 24px desktop',
    tailwindEquivalent: 'px-4 sm:px-6',
    usageContext: 'Responsive horizontal viewport gutters within the 1360px max-width container.',
  },
  {
    token: 'space-drawer-padding',
    cssVar: '--space-drawer-padding',
    remValue: '2rem',
    pxValue: '24px mobile / 32px desktop',
    tailwindEquivalent: 'p-6 sm:p-8',
    usageContext: 'Internal padding for the Opportunity Detail Drawer and verification dialogs.',
  },
];

export interface ElevationAndRadiusSpec {
  id: string;
  cssVar: string;
  category: 'Radius' | 'Border' | 'Shadow' | 'Z-Index' | 'Motion';
  value: string;
  tailwindClass: string;
  designRule: string;
}

export const SURFACE_AND_MOTION_TOKENS: ElevationAndRadiusSpec[] = [
  {
    id: 'radius-control',
    cssVar: '--radius-control',
    category: 'Radius',
    value: '8px (0.5rem)',
    tailwindClass: 'rounded-lg',
    designRule: 'All buttons, inputs, selects, and segmented filter tabs.',
  },
  {
    id: 'radius-card-sm',
    cssVar: '--radius-card-sm',
    category: 'Radius',
    value: '8px (0.5rem)',
    tailwindClass: 'rounded-lg',
    designRule: 'Inner eligibility callout strip inside a 12px card (r_inner = r_outer 12px - 4px optical inset).',
  },
  {
    id: 'radius-card-lg',
    cssVar: '--radius-card-lg',
    category: 'Radius',
    value: '12px (0.75rem)',
    tailwindClass: 'rounded-xl',
    designRule: 'Primary Opportunity Cards, Collections cards, and Studio panels. Never use rounded-3xl bubbles.',
  },
  {
    id: 'border-hairline',
    cssVar: '--color-border-default',
    category: 'Border',
    value: '1px solid #E2E8F0',
    tailwindClass: 'border border-[#E2E8F0]',
    designRule: 'Primary structural separator. Thick left borders (border-l-4) are banned across the platform.',
  },
  {
    id: 'shadow-card',
    cssVar: '--shadow-card',
    category: 'Shadow',
    value: '0 1px 2px 0 rgba(23, 32, 51, 0.04)',
    tailwindClass: 'shadow-xs',
    designRule: 'Single-elevation depth on active segmented tabs; standard cards rely on 1px #E2E8F0 border.',
  },
  {
    id: 'shadow-drawer',
    cssVar: '--shadow-drawer',
    category: 'Shadow',
    value: '0 20px 25px -5px rgba(15, 23, 42, 0.14)',
    tailwindClass: 'shadow-xl',
    designRule: 'Reserved strictly for modal dialogs and the Opportunity Detail overlay.',
  },
  {
    id: 'z-sticky-nav',
    cssVar: '--z-sticky-nav',
    category: 'Z-Index',
    value: '30',
    tailwindClass: 'z-30',
    designRule: 'Top navigation bar. Stays beneath modals (z-50) and toasts (z-60).',
  },
  {
    id: 'z-modal-drawer',
    cssVar: '--z-Modal-backdrop',
    category: 'Z-Index',
    value: '50',
    tailwindClass: 'z-50',
    designRule: 'Opportunity Detail Drawer, Report Issue Dialog, and Submit Opportunity Modal.',
  },
  {
    id: 'motion-fast',
    cssVar: '--motion-fast',
    category: 'Motion',
    value: '120ms cubic-bezier(0.16, 1, 0.3, 1)',
    tailwindClass: 'transition-colors duration-150',
    designRule: 'Hover color shifts on buttons, links, and filter chips. Instant tactile response.',
  },
  {
    id: 'motion-standard',
    cssVar: '--motion-standard',
    category: 'Motion',
    value: '180ms cubic-bezier(0.16, 1, 0.3, 1)',
    tailwindClass: 'transition-all duration-150',
    designRule: 'Tab transitions, filter state updates, and collapsible disclosures.',
  },
  {
    id: 'motion-drawer',
    cssVar: '--motion-drawer',
    category: 'Motion',
    value: '220ms cubic-bezier(0.16, 1, 0.3, 1)',
    tailwindClass: 'transition-opacity duration-200',
    designRule: 'Modal and Detail Drawer entrance. Automatically disabled when prefers-reduced-motion: reduce is active.',
  },
];
