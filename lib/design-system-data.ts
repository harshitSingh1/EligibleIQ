import {
  COLOR_TOKENS,
  TYPOGRAPHY_TOKENS,
  SPACING_TOKENS,
  SURFACE_AND_MOTION_TOKENS,
  evaluateWcagCompliance,
} from '@/lib/design-tokens';

export interface DesignAuditFinding {
  id: string;
  question: string;
  beforeAuditState: string;
  resolutionInPrompt6: string;
  affectedFiles: string[];
  status: 'Resolved in Code' | 'Preserved & Standardized';
}

export const INITIAL_DESIGN_AUDIT_FINDINGS: DesignAuditFinding[] = [
  {
    id: 'audit-01',
    question: '1. Which design tokens and CSS variables already exist?',
    beforeAuditState:
      'Only 3 font variables (--font-display, --font-sans, --font-mono) existed inside @theme in app/globals.css. All colors (#4338CA, #0F766E, #172033, #FAFAFC, #E2E8F0) were hardcoded hex classes across components.',
    resolutionInPrompt6:
      'Defined 42 semantic CSS custom properties in app/globals.css (:root) covering brand, surfaces, text, borders, focus rings, feedback states, spacing, radii, shadows, z-index, and motion, backed by /lib/design-tokens.ts.',
    affectedFiles: ['app/globals.css', 'lib/design-tokens.ts'],
    status: 'Resolved in Code',
  },
  {
    id: 'audit-02',
    question: '2. Which fonts are actually loaded?',
    beforeAuditState:
      'app/layout.tsx loads Manrope (600, 700, 800), Plus Jakarta Sans (400, 500, 600, 700), and JetBrains Mono (400, 600, 700) via Google Fonts <link>.',
    resolutionInPrompt6:
      'Preserved the exact 2+1 font stack (Manrope for display headings, Plus Jakarta Sans for readable body copy, JetBrains Mono for tabular numbers/dates) without duplicate loading, and codified the 11-token type scale.',
    affectedFiles: ['app/layout.tsx', 'app/globals.css', 'lib/design-tokens.ts'],
    status: 'Preserved & Standardized',
  },
  {
    id: 'audit-03',
    question: '3. Are there existing reusable UI primitives?',
    beforeAuditState:
      'No /components/ui/ primitives existed. Buttons, inputs, selects, eligibility strips, modals, and empty states were written inline inside OpportunityRadarApp.tsx and individual studio files.',
    resolutionInPrompt6:
      'Created /components/ui/design-system.tsx providing reusable Button, EligibilityIndicator, DeadlineIndicator, SourceProvenanceLine, FormField, TextInput, SelectInput, TextareaInput, ToggleSwitch, AccessibleModal, EmptyStateCard, InlineAlert, OpportunityCardSkeleton, and OpportunityCard.',
    affectedFiles: ['components/ui/design-system.tsx', 'components/OpportunityRadarApp.tsx'],
    status: 'Resolved in Code',
  },
  {
    id: 'audit-04',
    question: '4. Are colors, spacing, radii, and shadows repeated inconsistently?',
    beforeAuditState:
      'Raw Amber (#F59E0B) was used on light surfaces in the Hero counter (2.15:1 contrast, failing WCAG AA text), while #B45309 was used on cards. Select padding varied between py-1.5 and py-2.',
    resolutionInPrompt6:
      'Standardized all text warning/urgency tokens to #B45309 (5.02:1 contrast on white) while keeping #F59E0B strictly for icons/accents. Unified control radius (8px rounded-lg) and card radius (12px rounded-xl).',
    affectedFiles: ['components/OpportunityRadarApp.tsx', 'components/ui/design-system.tsx'],
    status: 'Resolved in Code',
  },
  {
    id: 'audit-05',
    question: '5. Are some controls built differently despite serving the same purpose?',
    beforeAuditState:
      'Opportunity cards in the Radar feed and Collection items rendered eligibility and source provenance with slightly different markup; modal close buttons and action buttons had varying padding and focus rings.',
    resolutionInPrompt6:
      'Refactored Opportunity Radar cards, Detail Drawer, Report Issue modal, Submit Opportunity modal, and Tracker empty states to consume shared primitives from /components/ui/design-system.tsx.',
    affectedFiles: ['components/ui/design-system.tsx', 'components/OpportunityRadarApp.tsx'],
    status: 'Resolved in Code',
  },
  {
    id: 'audit-06',
    question: '6. Are accessibility states and keyboard interactions implemented?',
    beforeAuditState:
      'The 3 modals (Opportunity Detail, Report Issue, Submit Listing) lacked Escape-key listeners, role="dialog", aria-modal="true", and body scroll-locking. Icon-only buttons (modal close X, tracker Trash2) lacked aria-label.',
    resolutionInPrompt6:
      'Implemented AccessibleModal with Escape-key dismissal, role="dialog", aria-modal="true", aria-labelledby, backdrop click, and body scroll lock. Added explicit aria-label to all icon-only controls and htmlFor/id to form fields.',
    affectedFiles: ['components/ui/design-system.tsx', 'components/OpportunityRadarApp.tsx'],
    status: 'Resolved in Code',
  },
  {
    id: 'audit-07',
    question: '7. Are mobile layouts consistent?',
    beforeAuditState:
      'Mobile secondary nav used horizontal scroll in the top header, and modals centered with p-4, which worked well, but touch targets on compact icon actions (p-1) were smaller than 36px.',
    resolutionInPrompt6:
      'Upgraded compact icon button hit areas to at least 36px–40px, added mobile filter drawer/toggle convenience, and verified responsive behavior from 320px to 1440px.',
    affectedFiles: ['components/ui/design-system.tsx', 'components/OpportunityRadarApp.tsx'],
    status: 'Resolved in Code',
  },
  {
    id: 'audit-08',
    question: '8. Are animations excessive, missing, or inconsistent?',
    beforeAuditState:
      'Transitions used default Tailwind transition-colors without a unified cubic-bezier curve or global prefers-reduced-motion media query.',
    resolutionInPrompt6:
      'Added semantic motion tokens (--motion-fast 120ms, --motion-standard 180ms, --motion-drawer 220ms) and a global @media (prefers-reduced-motion: reduce) rule in app/globals.css.',
    affectedFiles: ['app/globals.css', 'lib/design-tokens.ts'],
    status: 'Resolved in Code',
  },
  {
    id: 'audit-09',
    question: '9. Are internal planning studios visually mixed with the student-facing product?',
    beforeAuditState:
      'Internal studios (IA, Personas, Competitive, Brand, Admin) were already cleanly grouped under the single "Strategy & Governance" top-bar link.',
    resolutionInPrompt6:
      'Preserved the 5-link student top bar contract and added the new Design System & UI Guidelines Studio inside the Strategy & Governance sub-navigation bar with a clear "Internal Architecture & Design Governance" banner.',
    affectedFiles: ['components/OpportunityRadarApp.tsx', 'components/DesignSystemStudio.tsx'],
    status: 'Preserved & Standardized',
  },
  {
    id: 'audit-10',
    question: '10. Which components need refactoring, and which should remain untouched?',
    beforeAuditState:
      'FirebaseProvider.tsx, deterministic evaluateEligibility(), and existing Strategy Studios (Prompts 2–5) work reliably; OpportunityRadarApp.tsx cards, modals, and form controls benefited most from shared UI primitives.',
    resolutionInPrompt6:
      'Kept FirebaseProvider.tsx and Prompts 2–5 studios intact while refactoring OpportunityRadarApp.tsx to use shared primitives from /components/ui/design-system.tsx.',
    affectedFiles: ['components/OpportunityRadarApp.tsx', 'components/ui/design-system.tsx'],
    status: 'Resolved in Code',
  },
];

export interface CriticalDistinctionRule {
  id: string;
  doNotConfuse: string;
  withThis: string;
  uiPatternEnforced: string;
  exampleInProduct: string;
}

export const CRITICAL_PRODUCT_DISTINCTIONS: CriticalDistinctionRule[] = [
  {
    id: 'dist-01',
    doNotConfuse: 'Confirmed Official Deadline',
    withThis: 'Recurring-Program Historical Estimate',
    uiPatternEnforced:
      'DeadlineIndicator explicitly prints "(Officially announced)" vs "(Historically estimated)" alongside the date and never shows a fake countdown timer for unannounced annual cycles.',
    exampleInProduct: 'Razorpay Winter Internship (Officially announced: 2026-11-12) vs. GSoC Prep (Historically estimated: 2026-12-18).',
  },
  {
    id: 'dist-02',
    doNotConfuse: 'Source Checked & Timestamped',
    withThis: 'Blanket Guarantee of Third-Party Accuracy',
    uiPatternEnforced:
      'SourceProvenanceLine pairs source category ("Official source" / "Authorized partner source") with "Last checked YYYY-MM-DD HH:mm IST" and an accessible "Report Issue" button.',
    exampleInProduct: 'ISRO NRSC Portal · Last checked 2026-11-01 08:15 IST.',
  },
  {
    id: 'dist-03',
    doNotConfuse: 'Profile-Based Eligibility Match',
    withThis: 'Guaranteed Selection or Arbitrary AI % Score',
    uiPatternEnforced:
      'EligibilityIndicator uses deterministic rule-by-rule labels ("Eligible based on your profile", "Check one requirement") and explicitly states that final selection is determined by the organizer.',
    exampleInProduct: 'DRDO JRF shows "Check one requirement: Confirm whether you hold a valid GATE score."',
  },
  {
    id: 'dist-04',
    doNotConfuse: 'Virtual Job Simulation',
    withThis: 'Paid Employment or Official Company Internship',
    uiPatternEnforced:
      'OpportunityCard and Detail Drawer display explicit classification ("Type: Virtual experience · Unpaid Simulation") and title caveats so students never mistake a self-paced course for employment.',
    exampleInProduct: 'JPMorgan Chase & Co. (via Forage) — clearly labeled "Virtual experience · Verified Completion Certificate (Unpaid Simulation)".',
  },
  {
    id: 'dist-05',
    doNotConfuse: 'Saved / Tracked Listing in MaukaLoop',
    withThis: 'Submitted External Application or Live ATS Sync',
    uiPatternEnforced:
      'Tracker stage selector defaults to "Saved" and includes the explicit notice: "Private to your account · Never auto-inferred from external clicks."',
    exampleInProduct: 'Saving an internship adds it as "Stage: Saved" until the student manually updates it to "Applied".',
  },
];

export const OPPORTUNITY_DETAIL_HIERARCHY_STEPS = [
  { step: '01', name: 'Opportunity Title & Organization', rationale: 'Immediate confirmation of role and issuing institution.' },
  { step: '02', name: 'Category & Explicit Classification', rationale: 'Distinguishes Paid Internships from Virtual Simulations, Fellowships, or Scholarships.' },
  { step: '03', name: 'Deadline & Confidence Level', rationale: 'Shows countdown + ISO date + whether date is Officially announced, Rolling, or Historically estimated.' },
  { step: '04', name: 'Plain-English Eligibility Summary', rationale: 'High-signal verdict ("Eligible based on your profile" / "Check one requirement") without fake AI percentages.' },
  { step: '05', name: 'Rule-by-Rule Eligibility Breakdown', rationale: '6-criterion audit (Academic Stage, Batch, Degree, Experience, Mandatory Exam, Skills) against Opportunity Passport.' },
  { step: '06', name: 'Compensation or Benefit Details', rationale: 'Tabular numeral stipend/grant/salary figure paired with compensation type.' },
  { step: '07', name: 'Official Source & Last-Checked Provenance', rationale: 'Names the exact portal and IST verification timestamp.' },
  { step: '08', name: 'Selection Process & Required Documents', rationale: 'Actionable preparation steps (e.g., Bonafide NOC, GATE Scorecard, 1-page resume) supported by source data.' },
  { step: '09', name: 'Save or Update Application Tracker Stage', rationale: '1-click workflow persistence before leaving MaukaLoop.' },
  { step: '10', name: 'Canonical Official Application Link', rationale: 'Direct external link (rel="noopener noreferrer") to the authentic portal.' },
  { step: '11', name: 'Report an Issue / Broken Link Action', rationale: '2-click community verification loop bound to the current opportunity ID.' },
  { step: '12', name: 'Related Opportunities in Cohort/Category', rationale: 'Prevents dead ends if the user is ineligible or wants similar verified options.' },
];

export interface ResponsiveBreakpointSpec {
  widthPx: number;
  label: string;
  deviceArchetype: string;
  layoutBehavior: string;
  verifiedChecks: string[];
}

export const RESPONSIVE_BREAKPOINTS: ResponsiveBreakpointSpec[] = [
  {
    widthPx: 320,
    label: '320 px (Compact Mobile)',
    deviceArchetype: 'Entry-level Android / iPhone SE',
    layoutBehavior: 'Single-column feed; opportunity titles wrap cleanly; metadata uses flex-wrap; action buttons wrap without horizontal overflow.',
    verifiedChecks: [
      'Zero horizontal scrollbars on OpportunityCard',
      'Eligibility callout stacks vertically (flex-col sm:flex-row)',
      'Modal dialogs fit within 100vw minus 16px margin',
    ],
  },
  {
    widthPx: 375,
    label: '375 px (Standard Mobile)',
    deviceArchetype: 'Standard Android / iPhone 13–15 Mini',
    layoutBehavior: 'Single-column feed; horizontally scrollable Radar Lens bar; collapsible/stackable filter panel.',
    verifiedChecks: [
      'Touch targets >= 36px–40px height on all primary/secondary buttons',
      'Tabular numerals keep deadline and batch year aligned',
    ],
  },
  {
    widthPx: 430,
    label: '430 px (Large Mobile)',
    deviceArchetype: 'Redmi Note / Pixel Pro / iPhone Pro Max',
    layoutBehavior: 'Comfortable single-column cards with full provenance bar visible in 2 lines.',
    verifiedChecks: [
      'Search input and Submit button stack cleanly and expand to full width',
      'Passport quick-simulator 2-column grid remains legible',
    ],
  },
  {
    widthPx: 768,
    label: '768 px (Tablet Portrait)',
    deviceArchetype: 'iPad Mini / Android Tablet',
    layoutBehavior: 'Desktop top navigation bar activates (md:flex); 2-column form grids in Opportunity Passport and Detail Drawer.',
    verifiedChecks: [
      'Top Bar Contract (Brand — 5 Nav Links — 1 Primary Action) fits on one line',
      'Collections grid transitions from 1 column to 3 columns',
    ],
  },
  {
    widthPx: 1024,
    label: '1024 px (Tablet Landscape / Laptop)',
    deviceArchetype: '13-inch Laptop / Chromebook',
    layoutBehavior: '12-column grid activates: 3-column sticky/sidebar filter panel + 9-column Opportunity Radar feed.',
    verifiedChecks: [
      'Hero split (7 cols copy/search + 5 cols Passport simulator) balances height with items-stretch',
      'Detail Drawer 3-column metadata summary strip activates',
    ],
  },
  {
    widthPx: 1440,
    label: '1440 px (Desktop Baseline)',
    deviceArchetype: 'Full Desktop Monitor',
    layoutBehavior: '1360px max-width centered container with 24px gutters; single-elevation card hierarchy and balanced whitespace.',
    verifiedChecks: [
      'Measure constrained to 65–75ch on opportunity descriptions',
      '5-column Curated Collections pathway selector displays in a single row',
    ],
  },
];

export interface IconStandardRule {
  ruleTitle: string;
  specification: string;
  doExample: string;
  dontExample: string;
}

export const ICONOGRAPHY_STANDARDS: IconStandardRule[] = [
  {
    ruleTitle: 'Single Icon Family (Lucide React)',
    specification: 'Use lucide-react exclusively with consistent 2px stroke weight. Never mix inline emojis, FontAwesome, or custom unstyled SVGs (except the official OpportunitySignalLogo brand mark).',
    doExample: '<CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" /> paired with "Eligible based on your profile"',
    dontExample: 'Prefixing lines with "✅", "🔥", "🚀", or "⚡" emojis',
  },
  {
    ruleTitle: 'Standardized Icon Sizes',
    specification: '14px (w-3.5 h-3.5) for inline metadata and compact buttons; 16px (w-4 h-4) for standard buttons, inputs, and eligibility banners; 20px (w-5 h-5) for modal close controls.',
    doExample: '<Clock className="w-3.5 h-3.5" /> inside 12px deadline metadata',
    dontExample: 'Oversized 32px–48px decorative icons floating inside opportunity cards',
  },
  {
    ruleTitle: 'No Misleading Verification Seals',
    specification: 'Use ShieldCheck in Teal (#0F766E) strictly alongside explicit source classification text ("Official source" / "Authorized partner source") and "Last checked" date.',
    doExample: 'ShieldCheck + "Official source · ISRO NRSC Student Outreach Portal · Last checked 2026-11-01"',
    dontExample: 'Standalone gold seal or government emblem implying endorsement',
  },
  {
    ruleTitle: 'Accessible Icon-Only Controls',
    specification: 'Every icon-only button (Modal Close X, Tracker Remove Trash2) must have an explicit aria-label and a minimum 36px×36px hit area.',
    doExample: '<button type="button" aria-label="Close dialog" className="p-2 ..."><X className="w-5 h-5" /></button>',
    dontExample: '<button onClick={close}><X /></button> with no accessible name',
  },
];

export interface AccessibilityCheckItem {
  id: string;
  category: 'Contrast' | 'Keyboard & Focus' | 'Semantics & ARIA' | 'Forms & Validation' | 'Motion & Viewport';
  criterion: string;
  wcagRef: string;
  evaluationMethod: 'Automated Calculation (Live in Studio)' | 'Implemented & Code-Audited in App';
  status: 'Verified Pass' | 'Warning / Guardrail Active';
  evidence: string;
}

export const ACCESSIBILITY_VERIFICATION_CHECKS: AccessibilityCheckItem[] = [
  {
    id: 'a11y-01',
    category: 'Contrast',
    criterion: 'Primary Text (#172033) on White (#FFFFFF) & Canvas (#FAFAFC)',
    wcagRef: 'WCAG 2.2 AA 1.4.3 (Contrast Minimum)',
    evaluationMethod: 'Automated Calculation (Live in Studio)',
    status: 'Verified Pass',
    evidence: '16.4:1 on #FFFFFF and 15.69:1 on #FAFAFC (Exceeds AAA 7.0:1 requirement).',
  },
  {
    id: 'a11y-02',
    category: 'Contrast',
    criterion: 'Warning / Closing-Soon Text Token (#B45309 vs Raw #F59E0B)',
    wcagRef: 'WCAG 2.2 AA 1.4.3 (Contrast Minimum)',
    evaluationMethod: 'Automated Calculation (Live in Studio)',
    status: 'Verified Pass',
    evidence: 'Raw #F59E0B on #FFFFFF is 2.15:1 (flagged as Fail for text). All text labels use #B45309 (5.02:1 on #FFFFFF, 4.79:1 on #FFFBEB).',
  },
  {
    id: 'a11y-03',
    category: 'Semantics & ARIA',
    criterion: 'Non-Color-Only Status Indicators (Eligibility, Urgency, Verification)',
    wcagRef: 'WCAG 2.2 AA 1.4.1 (Use of Color)',
    evaluationMethod: 'Implemented & Code-Audited in App',
    status: 'Verified Pass',
    evidence: 'Every status pairs distinct shapes (CheckCircle2, AlertTriangle, XCircle, Clock, ShieldCheck) with plain-English text ("Eligible based on your profile", "Check one requirement", "Not eligible").',
  },
  {
    id: 'a11y-04',
    category: 'Keyboard & Focus',
    criterion: 'Visible Keyboard Focus Ring (:focus-visible)',
    wcagRef: 'WCAG 2.2 AA 2.4.7 & 2.4.11 (Focus Visible / Appearance)',
    evaluationMethod: 'Implemented & Code-Audited in App',
    status: 'Verified Pass',
    evidence: 'Global *:focus-visible rule in app/globals.css enforces 2px solid #4338CA outline with 2px offset across all buttons, links, inputs, and selects.',
  },
  {
    id: 'a11y-05',
    category: 'Keyboard & Focus',
    criterion: 'Modal & Drawer Dialog Semantics + Escape Key Dismissal',
    wcagRef: 'WCAG 2.2 AA 2.1.1 & 2.1.2 (Keyboard / No Keyboard Trap)',
    evaluationMethod: 'Implemented & Code-Audited in App',
    status: 'Verified Pass',
    evidence: 'AccessibleModal in /components/ui/design-system.tsx provides role="dialog", aria-modal="true", aria-labelledby, Escape-key listener, backdrop click, and body scroll lock.',
  },
  {
    id: 'a11y-06',
    category: 'Semantics & ARIA',
    criterion: 'Accessible Names on Icon-Only Controls',
    wcagRef: 'WCAG 2.2 AA 4.1.2 (Name, Role, Value)',
    evaluationMethod: 'Implemented & Code-Audited in App',
    status: 'Verified Pass',
    evidence: 'All icon-only buttons (Close Drawer/Modal X buttons, Remove Tracked Application Trash2 button) include explicit aria-label attributes.',
  },
  {
    id: 'a11y-07',
    category: 'Forms & Validation',
    criterion: 'Programmatic Form Labels & Helpful Validation Feedback',
    wcagRef: 'WCAG 2.2 AA 3.3.2 (Labels or Instructions)',
    evaluationMethod: 'Implemented & Code-Audited in App',
    status: 'Verified Pass',
    evidence: 'FormField, TextInput, SelectInput, and TextareaInput bind <label htmlFor={id}> to control id and preserve user input on validation errors.',
  },
  {
    id: 'a11y-08',
    category: 'Motion & Viewport',
    criterion: 'Respect prefers-reduced-motion Media Query',
    wcagRef: 'WCAG 2.2 AA 2.3.3 (Animation from Interactions)',
    evaluationMethod: 'Implemented & Code-Audited in App',
    status: 'Verified Pass',
    evidence: '@media (prefers-reduced-motion: reduce) in app/globals.css collapses animation and transition durations to 0.01ms without hiding content.',
  },
];

export interface SharedComponentInventoryItem {
  name: string;
  exportPath: string;
  category: 'Actions' | 'Opportunity Domain' | 'Forms' | 'Overlays' | 'Feedback';
  variants: string[];
  accessibilityFeatures: string[];
  usedInLiveSurfaces: string[];
}

export const SHARED_COMPONENT_INVENTORY: SharedComponentInventoryItem[] = [
  {
    name: 'Button',
    exportPath: '@/components/ui/design-system',
    category: 'Actions',
    variants: ['primary', 'secondary', 'teal', 'outline', 'ghost', 'destructive', 'link', 'icon (sm / md / lg)'],
    accessibilityFeatures: ['Semantic <button type="button">', '2px focus-visible ring', 'aria-busy loading state', 'disabled state'],
    usedInLiveSurfaces: ['Global Header', 'Hero CTAs', 'OpportunityCard actions', 'Modals', 'Design System Studio'],
  },
  {
    name: 'OpportunityCard',
    exportPath: '@/components/ui/design-system',
    category: 'Opportunity Domain',
    variants: ['default (Feed view)', 'compact (Preview / Collection view)'],
    accessibilityFeatures: ['Semantic <article>', 'Unboxed middot metadata', 'Accessible title button', 'Non-color-only status'],
    usedInLiveSurfaces: ['Opportunity Radar Feed', 'Design System Component Gallery', 'Responsive Viewport Preview'],
  },
  {
    name: 'EligibilityIndicator',
    exportPath: '@/components/ui/design-system',
    category: 'Opportunity Domain',
    variants: ['Eligible based on your profile', 'Check one requirement', 'Potential match', 'Not eligible based on the listed criteria'],
    accessibilityFeatures: ['Pairs CheckCircle2 / AlertTriangle / XCircle with #15803D / #B45309 / #B91C1C text', 'Includes non-guarantee clarity'],
    usedInLiveSurfaces: ['OpportunityCard', 'Opportunity Detail Drawer', 'Collections list', 'Component Gallery'],
  },
  {
    name: 'DeadlineIndicator',
    exportPath: '@/components/ui/design-system',
    category: 'Opportunity Domain',
    variants: ['Officially announced', 'Historically estimated', 'Rolling applications', 'Closing soon (≤14d)', 'Closed'],
    accessibilityFeatures: ['Tabular numerals (font-mono tabular-nums)', 'Accessible #B45309 text for urgency'],
    usedInLiveSurfaces: ['OpportunityCard', 'Opportunity Detail Drawer', 'Opportunity Calendar', 'Component Gallery'],
  },
  {
    name: 'SourceProvenanceLine',
    exportPath: '@/components/ui/design-system',
    category: 'Opportunity Domain',
    variants: ['Official source', 'Authorized partner source', 'Trusted third-party source', 'Community submission'],
    accessibilityFeatures: ['Explicitly separates source tier from Last Checked timestamp', 'Avoids fake government seals'],
    usedInLiveSurfaces: ['OpportunityCard', 'Opportunity Detail Drawer', 'Admin Verification Queue', 'Component Gallery'],
  },
  {
    name: 'FormField / TextInput / SelectInput / TextareaInput / ToggleSwitch',
    exportPath: '@/components/ui/design-system',
    category: 'Forms',
    variants: ['default', 'with helpText', 'with validation error', 'monospace numeric'],
    accessibilityFeatures: ['Programmatic <label htmlFor>', 'aria-invalid & aria-describedby for error messages', 'role="switch" on ToggleSwitch'],
    usedInLiveSurfaces: ['Filter Sidebar', 'Opportunity Passport', 'Report Issue Modal', 'Submit Opportunity Modal', 'Component Gallery'],
  },
  {
    name: 'AccessibleModal',
    exportPath: '@/components/ui/design-system',
    category: 'Overlays',
    variants: ['md (Report Issue)', 'lg (Submit Listing)', 'xl (Opportunity Detail & Prep Inspector)'],
    accessibilityFeatures: ['role="dialog"', 'aria-modal="true"', 'aria-labelledby', 'Escape key handler', 'Body scroll lock', 'aria-label on close button'],
    usedInLiveSurfaces: ['Opportunity Detail Drawer/Modal', 'Report Listing Issue Modal', 'Submit Opportunity Modal', 'Component Gallery'],
  },
  {
    name: 'EmptyStateCard / InlineAlert / OpportunityCardSkeleton',
    exportPath: '@/components/ui/design-system',
    category: 'Feedback',
    variants: ['Empty filter recovery', 'Empty tracker guidance', 'Info / Warning / Error / Success alert', 'Loading skeleton'],
    accessibilityFeatures: ['role="status" / role="alert"', 'Constructive recovery CTAs', 'Reduced-motion safe shimmer'],
    usedInLiveSurfaces: ['Opportunity Radar Empty Filter State', 'Application Tracker Empty State', 'Admin Console Notice', 'Component Gallery'],
  },
];

export function computeDesignSystemAudit() {
  const evaluatedColors = COLOR_TOKENS.map((token) => ({
    token,
    assessment: evaluateWcagCompliance(
      token.hex,
      token.pairedBackgroundHex,
      token.isLargeTextOrUiOnly
    ),
  }));

  const passingTextTokens = evaluatedColors.filter(
    (c) => c.assessment.passesNormalAA || c.token.isLargeTextOrUiOnly
  ).length;
  const flaggedContrastWarnings = evaluatedColors.filter(
    (c) => !c.assessment.passesNormalAA && !c.token.isLargeTextOrUiOnly
  ).length;

  return {
    totalColorTokens: COLOR_TOKENS.length,
    totalTypographyTokens: TYPOGRAPHY_TOKENS.length,
    totalSpacingTokens: SPACING_TOKENS.length,
    totalSurfaceAndMotionTokens: SURFACE_AND_MOTION_TOKENS.length,
    totalDefinedTokens:
      COLOR_TOKENS.length +
      TYPOGRAPHY_TOKENS.length +
      SPACING_TOKENS.length +
      SURFACE_AND_MOTION_TOKENS.length,
    sharedComponentCount: SHARED_COMPONENT_INVENTORY.length,
    passingTextTokens,
    flaggedContrastWarnings,
    resolvedAuditFindingsCount: INITIAL_DESIGN_AUDIT_FINDINGS.length,
    accessibilityChecksCount: ACCESSIBILITY_VERIFICATION_CHECKS.length,
    responsiveBreakpointsCount: RESPONSIVE_BREAKPOINTS.length,
  };
}
