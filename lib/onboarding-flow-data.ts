export interface InformationDisclosureField {
  id: string;
  fieldName: string;
  placement: 'Primary Card (Always Visible)' | 'Detail Drawer (Progressive Disclosure)' | 'Recurring Radar / Admin Context';
  whyItMatters: string;
  personasWhoNeedItMost: string;
  honestyRule: string;
}

export interface OnboardingApproachComparison {
  code: 'A' | 'B' | 'C';
  name: string;
  description: string;
  pros: string[];
  cons: string[];
  verdict: 'Recommended Hybrid (Adopted)' | 'Partially Adopted (Foundation)' | 'Rejected';
  rationale: string;
}

export interface OnboardingFieldSpec {
  id: string;
  fieldName: string;
  whyNeeded: string;
  isRequired: 'Optional (Has Sensible Default)' | 'Never Required for Browsing' | 'Do Not Collect (Privacy Guardrail)';
  whenAsked: 'Step 0: Anonymous Hero Bar (2 Clicks)' | 'Step 1: Progressive Opportunity Passport' | 'Step 2: Tracker / Alert Setup' | 'Never Asked';
  dependentFeatures: string[];
  privacyConsideration: string;
  howAnswerChangesExperience: string;
}

export interface First60SecondsStep {
  windowSeconds: string;
  title: string;
  userExperience: string;
  productMechanism: string;
}

export interface AccessibilityAndLowBandwidthSpec {
  id: string;
  category:
    | 'Mobile-First & Small Viewport Ergonomics'
    | 'Typography, Contrast & Readability'
    | 'Keyboard, Screen Reader & Focus Accessibility'
    | 'Low-Bandwidth, Caching & Reduced Motion';
  requirementTitle: string;
  specification: string;
  verificationCheck: string;
}

export interface ResearchValidationPlanItem {
  id: string;
  code: string;
  researchStatus: 'Planned (Awaiting Human Participants)' | 'Completed (Platform & Ecosystem Desk Audit)';
  researchType: 'User Interview Protocol' | 'Moderated Usability Task' | 'Live Behavioral Experiment';
  researchQuestion: string;
  targetParticipantProfile: string;
  samplePromptsOrTasks: string[];
  candidateSuccessMetric: string;
  decisionTriggeredByResult: string;
}

export const INFORMATION_DISCLOSURE_HIERARCHY: InformationDisclosureField[] = [
  {
    id: 'info-1',
    fieldName: '1. Opportunity Title & Organization',
    placement: 'Primary Card (Always Visible)',
    whyItMatters: 'Primary anchor for recognition and legitimacy.',
    personasWhoNeedItMost: 'All Personas (A–F)',
    honestyRule: 'Must use the real organization name, never clickbait titles like "Urgent Hiring ₹15 LPA".',
  },
  {
    id: 'info-2',
    fieldName: '2. Explicit Opportunity Category & Classification',
    placement: 'Primary Card (Always Visible)',
    whyItMatters: 'Prevents students from confusing a Virtual Simulation or Training Course with a Paid Internship or Job.',
    personasWhoNeedItMost: 'Persona A (1st-Yr) & Persona D (Graduate)',
    honestyRule: 'Simulations, courses, competitions, fellowships, and jobs must always carry distinct labels.',
  },
  {
    id: 'info-3',
    fieldName: '3. Plain-Language Eligibility Status',
    placement: 'Primary Card (Always Visible)',
    whyItMatters: 'Answers "Can I apply for this?" before the user wastes time clicking.',
    personasWhoNeedItMost: 'Persona B (2nd-Yr), Persona C (Final-Yr), Persona E (Exam-Qualified)',
    honestyRule: 'Use "Eligible based on your profile", "Check one requirement", "Potential match", or "Not eligible based on the listed criteria".',
  },
  {
    id: 'info-4',
    fieldName: '4. Application Deadline & Urgency Countdown',
    placement: 'Primary Card (Always Visible)',
    whyItMatters: 'Delivers on the core promise: "Never find out too late."',
    personasWhoNeedItMost: 'All Personas',
    honestyRule: 'Distinguish `Officially announced` dates from `Rolling` and `Estimated from historical cycle`.',
  },
  {
    id: 'info-5',
    fieldName: '5. Compensation / Stipend / Benefit & Type',
    placement: 'Primary Card (Always Visible)',
    whyItMatters: 'Helps students prioritize funded internships, stipends, and grants vs. unpaid simulations.',
    personasWhoNeedItMost: 'Persona B, Persona C, Persona D',
    honestyRule: 'Explicitly tag `Stipend`, `Salary`, `Grant`, `Prize`, or `Free Certificate`.',
  },
  {
    id: 'info-6',
    fieldName: '6. Eligible Academic Stages & Graduation Batches',
    placement: 'Primary Card (Always Visible)',
    whyItMatters: 'The #1 disqualifier in Indian campus/off-campus recruiting.',
    personasWhoNeedItMost: 'Persona A (2029), Persona B (2028), Persona C (2027), Persona D (2026)',
    honestyRule: 'Display exact batch years (e.g., `2027, 2028`) and stages.',
  },
  {
    id: 'info-7',
    fieldName: '7. Source Classification & Last-Checked Timestamp',
    placement: 'Primary Card (Always Visible)',
    whyItMatters: 'Establishes immediate trust and freshness provenance.',
    personasWhoNeedItMost: 'Persona C, Persona D, Persona E',
    honestyRule: 'Show `Official source` / `Verified partner` and exact `Checked YYYY-MM-DD` date.',
  },
  {
    id: 'info-8',
    fieldName: '8. Rule-by-Rule Eligibility Checklist (Matched vs. Verify)',
    placement: 'Detail Drawer (Progressive Disclosure)',
    whyItMatters: 'Shows the exact reasoning behind the card’s eligibility badge without cluttering the feed.',
    personasWhoNeedItMost: 'Persona B, Persona C, Persona E',
    honestyRule: 'Separate confirmed profile matches from items the user must verify on the official circular.',
  },
  {
    id: 'info-9',
    fieldName: '9. Eligible Degrees, Branches, Skills & Required Exams',
    placement: 'Detail Drawer (Progressive Disclosure)',
    whyItMatters: 'Allows non-CS students and GATE/NET qualifiers to confirm specialized criteria.',
    personasWhoNeedItMost: 'Persona C (ECE/Mech) & Persona E (GATE/NET)',
    honestyRule: 'Highlight both matched skills and unverified skills.',
  },
  {
    id: 'info-10',
    fieldName: '10. Canonical Official URL & Issue Reporting Action',
    placement: 'Detail Drawer (Progressive Disclosure)',
    whyItMatters: 'Provides direct access to the primary source and a 2-click safety valve if the link breaks.',
    personasWhoNeedItMost: 'All Personas',
    honestyRule: 'Link directly to the official portal; never route through ad blogs.',
  },
  {
    id: 'info-11',
    fieldName: '11. Historical Opening Window & Preparation Checklist',
    placement: 'Recurring Radar / Admin Context',
    whyItMatters: 'Enables 1st and 2nd-year students to prepare 30–60 days before annual cohorts open.',
    personasWhoNeedItMost: 'Persona A & Persona B',
    honestyRule: 'Always label future cycles as historical estimates until officially announced.',
  },
];

export const ONBOARDING_APPROACH_COMPARISON: OnboardingApproachComparison[] = [
  {
    code: 'A',
    name: 'Option A: Browse First, Personalize Later',
    description: 'Users land directly on the full opportunity feed with zero questions asked.',
    pros: ['Zero initial friction', 'Immediate proof that real listings exist'],
    cons: ['First-year or recent-graduate visitors may see listings meant for other batches before discovering filters'],
    verdict: 'Partially Adopted (Foundation)',
    rationale: 'Forms our zero-wall foundation, enhanced by Option C’s inline 2-click stage/batch selector.',
  },
  {
    code: 'B',
    name: 'Option B: Require Full Profile Setup Before Browsing',
    description: 'Gate the opportunity feed behind a multi-step registration and academic profile wizard.',
    pros: ['Captures structured user data upfront'],
    cons: ['High bounce rate (especially from WhatsApp/Telegram mobile clicks)', 'Violates student trust before demonstrating value'],
    verdict: 'Rejected',
    rationale: 'Explicitly rejected. Students clicking a shared link on mobile will abandon a 6-step form before seeing a single opportunity.',
  },
  {
    code: 'C',
    name: 'Option C (With Option A Foundation): Browse Immediately + 2-Click Inline Personalization',
    description: 'Users see live opportunities immediately on landing, with an inline 2-question Passport box (Academic Stage + Graduation Batch) right in the Hero that updates eligibility in real time—followed by progressive optional fields in the Opportunity Passport tab.',
    pros: [
      'Delivers value in <15 seconds with zero login wall',
      '2 clicks (Stage + Batch) solve 80% of Indian student eligibility filtering',
      'Progressive depth for skills, branch, and exams when the user chooses to refine further',
    ],
    cons: ['Requires clean default state so unconfigured visitors still understand the eligibility badges'],
    verdict: 'Recommended Hybrid (Adopted)',
    rationale: 'Best alignment with "Never find out too late"—proves utility immediately while making personalization effortless.',
  },
];

export const ONBOARDING_FIELD_SPECIFICATION: OnboardingFieldSpec[] = [
  {
    id: 'field-stage',
    fieldName: 'Current Academic Stage (1st Yr, 2nd Yr, 3rd Yr, Final Yr, Graduate, Early Pro)',
    whyNeeded: 'Primary determinant of whether a student qualifies for beginner programs, summer internships, or full-time fresher roles.',
    isRequired: 'Optional (Has Sensible Default)',
    whenAsked: 'Step 0: Anonymous Hero Bar (2 Clicks)',
    dependentFeatures: ['Eligibility status badge', 'Recommended lens', 'Audience stage callout'],
    privacyConsideration: 'Low sensitivity; stored in `localStorage` until user opts to sign in.',
    howAnswerChangesExperience: 'Immediately recalculates `Eligible` vs. `Not eligible` across every card in the feed.',
  },
  {
    id: 'field-batch',
    fieldName: 'Graduation Year / Batch (e.g., 2026, 2027, 2028, 2029)',
    whyNeeded: 'Indian off-campus drives and fellowships strictly enforce passout year cutoffs.',
    isRequired: 'Optional (Has Sensible Default)',
    whenAsked: 'Step 0: Anonymous Hero Bar (2 Clicks)',
    dependentFeatures: ['Batch eligibility rule check', 'Batch filter dropdown'],
    privacyConsideration: 'Low sensitivity cohort attribute.',
    howAnswerChangesExperience: 'Flags or hides drives restricted to other graduating batches.',
  },
  {
    id: 'field-degree-branch',
    fieldName: 'Degree Program & Branch (e.g., B.Tech CSE, ECE, Mech, B.Sc, M.Tech)',
    whyNeeded: 'Matches degree-restricted fellowships, PSU notifications, and core engineering drives.',
    isRequired: 'Optional (Has Sensible Default)',
    whenAsked: 'Step 1: Progressive Opportunity Passport',
    dependentFeatures: ['Degree & branch eligibility rule check'],
    privacyConsideration: 'Academic category only; does not require uploading mark sheets.',
    howAnswerChangesExperience: 'Surfaces degree-specific matches and highlights when a listing is restricted to specific streams.',
  },
  {
    id: 'field-skills',
    fieldName: 'Technical & Domain Skills (Up to 20 tags)',
    whyNeeded: 'Highlights skill overlap vs. skills to prepare inside the opportunity detail drawer.',
    isRequired: 'Never Required for Browsing',
    whenAsked: 'Step 1: Progressive Opportunity Passport',
    dependentFeatures: ['Skill match / check-requirement explanation in detail drawer'],
    privacyConsideration: 'User-editable tags; deletable in 1 click.',
    howAnswerChangesExperience: 'Changes `Check one requirement (Skill alignment)` to `Confirmed` when user possesses the listed skills.',
  },
  {
    id: 'field-exams',
    fieldName: 'Qualified National Examinations (GATE, CSIR-NET, UGC-NET, CAT, TCS NQT)',
    whyNeeded: 'Unlocks eligibility matching for national labs (ISRO/DRDO/CSIR), PSUs, and AICTE PG schemes.',
    isRequired: 'Never Required for Browsing',
    whenAsked: 'Step 1: Progressive Opportunity Passport',
    dependentFeatures: ['Required Exam rule check'],
    privacyConsideration: 'Stores only the exam name tag—never asks for roll number or scorecard PDF.',
    howAnswerChangesExperience: 'Marks exam-mandatory government and research opportunities as eligible to inspect.',
  },
  {
    id: 'field-experience',
    fieldName: 'Prior Full-Time Experience (Months: 0 to 36+)',
    whyNeeded: 'Distinguishes zero-experience freshers from 1–3 year working professionals.',
    isRequired: 'Optional (Has Sensible Default)',
    whenAsked: 'Step 1: Progressive Opportunity Passport',
    dependentFeatures: ['Maximum experience cap check', 'Working professional filter'],
    privacyConsideration: 'Single integer in months; no employer history required.',
    howAnswerChangesExperience: 'Prevents experienced roles from cluttering fresher feeds and vice versa.',
  },
  {
    id: 'field-never-collect',
    fieldName: 'Phone Number, Exact Date of Birth, Caste/Category, Family Income, Aadhaar, or College ID Upload',
    whyNeeded: 'NOT collected by MaukaLoop.',
    isRequired: 'Do Not Collect (Privacy Guardrail)',
    whenAsked: 'Never Asked',
    dependentFeatures: ['None — when an official scholarship has income/category rules, MaukaLoop displays the rule text for the user to self-verify on the official portal.'],
    privacyConsideration: 'Strict data minimization: never collect sensitive personal data when self-verification on the official notice is sufficient.',
    howAnswerChangesExperience: 'Protects student privacy and eliminates onboarding anxiety.',
  },
];

export const FIRST_60_SECONDS_BLUEPRINT: First60SecondsStep[] = [
  {
    windowSeconds: '0s – 10s',
    title: 'Instant Value Clarity & Zero-Wall Feed',
    userExperience: 'User lands and immediately reads "Discover opportunities before they pass you by" alongside live, verified opportunity cards—no popup, no signup wall.',
    productMechanism: 'Server/client pre-seeded catalog + clear 1-line tagline ("Never find out too late").',
  },
  {
    windowSeconds: '10s – 25s',
    title: '2-Click Cohort Calibration (Stage + Batch)',
    userExperience: 'User selects their Academic Stage (e.g., "Second Year") and Batch ("2028")—or clicks the "2nd-Year B.Tech Signature Demo" button.',
    productMechanism: 'Hero Opportunity Passport box recalculates `Eligible` and `Closing Soon` counts in real time.',
  },
  {
    windowSeconds: '25s – 45s',
    title: 'First High-Signal Discovery & Rule Inspection',
    userExperience: 'User spots an opportunity marked "Eligible based on your profile", opens the detail drawer, and sees the plain-English checklist of why they match and when it was last verified.',
    productMechanism: 'Progressive disclosure drawer with `evaluateEligibility` rule breakdown and source provenance.',
  },
  {
    windowSeconds: '45s – 60s',
    title: 'Informed Action (Save to Tracker or Open Official Source)',
    userExperience: 'User saves the opportunity to their Tracker (or opens the official `.gov.in` / `.ac.in` / employer link directly) having experienced MaukaLoop’s core promise in under a minute.',
    productMechanism: 'Local-first Tracker save + direct canonical link routing.',
  },
];

export const ACCESSIBILITY_AND_LOW_BANDWIDTH_SPECS: AccessibilityAndLowBandwidthSpec[] = [
  {
    id: 'a11y-1',
    category: 'Mobile-First & Small Viewport Ergonomics',
    requirementTitle: 'Responsive Card & Journey Layout (360px–412px Android Viewports)',
    specification:
      'All opportunity cards, filter bars, and journey stages stack vertically on mobile viewports without forcing horizontal table scrolling for core tasks. Interactive buttons maintain >=36px–44px touch target height.',
    verificationCheck: 'Verified responsive grid (`grid-cols-1 md:grid-cols-2 lg:grid-cols-12`) across all tabs.',
  },
  {
    id: 'a11y-2',
    category: 'Typography, Contrast & Readability',
    requirementTitle: 'WCAG AA Contrast & Tabular Numerals for Deadlines',
    specification:
      'Primary text uses Deep Slate (`#172033`) on Soft White (`#FAFAFC` / `#FFFFFF`). Semantic eligibility states pair color with explicit text and icons (`CheckCircle2`, `AlertTriangle`, `XCircle`) so color-blind users never rely on color alone. All deadlines and batch years use `font-mono tabular-nums`.',
    verificationCheck: 'All status badges include both icon and explicit plain-language label.',
  },
  {
    id: 'a11y-3',
    category: 'Keyboard, Screen Reader & Focus Accessibility',
    requirementTitle: 'Explicit Form Labels, ARIA Attributes & Focus Rings',
    specification:
      'Every `<select>` and `<input>` has an associated `<label>` or `aria-label`. Interactive buttons use explicit `type="button"` and visible `focus-visible:outline-[#4338CA]` rings.',
    verificationCheck: 'Verified across Passport, Filters, Tracker, and Studio controls.',
  },
  {
    id: 'a11y-4',
    category: 'Low-Bandwidth, Caching & Reduced Motion',
    requirementTitle: 'Zero Heavy Media Payload & Local-First Resilience',
    specification:
      'Opportunity cards use pure typography and lightweight SVG icons (`lucide-react`) with zero stock photography or autoplay video, keeping initial payload fast on throttled hostel Wi-Fi or 4G mobile data. Animations are kept minimal and non-blocking.',
    verificationCheck: 'Zero external banner images in feed; instant client-side filter transitions.',
  },
];

export const RESEARCH_VALIDATION_PLAN: ResearchValidationPlanItem[] = [
  {
    id: 'val-1',
    code: 'RES-01',
    researchStatus: 'Completed (Platform & Ecosystem Desk Audit)',
    researchType: 'Live Behavioral Experiment',
    researchQuestion:
      'How do existing student platforms (Unstop, Internshala, InternAtlas, UpNxtWork, AICTE, Opportunity Desk) structure eligibility filters, deadlines, and monetization?',
    targetParticipantProfile: '16 audited competitor and upstream ecosystem platforms (Prompt 3).',
    samplePromptsOrTasks: [
      'Audit 32 discovery, eligibility, workflow, and verification capabilities across 12 representative platforms.',
    ],
    candidateSuccessMetric: '384 matrix cells documented with explicit evidence badges (`Verified Official`, `Competitor Claim`, `Strategic Analysis`, `Not Verified`).',
    decisionTriggeredByResult: 'Established our 7 core differentiation hypotheses and ruled out display ads / paid EdTech course upsells.',
  },
  {
    id: 'val-2',
    code: 'RES-02',
    researchStatus: 'Planned (Awaiting Human Participants)',
    researchType: 'User Interview Protocol',
    researchQuestion:
      'How do 1st, 2nd, and 4th-year B.Tech students in Tier-2/Tier-3 colleges currently discover opportunities, and what caused the last opportunity they missed?',
    targetParticipantProfile:
      '18 students (6 First-Year Persona A, 6 Second-Year Persona B, 6 Final-Year Persona C across CSE, ECE, and Mechanical branches).',
    samplePromptsOrTasks: [
      '"Walk me through the last internship, fellowship, or hackathon you found out about too late. Where did you hear about it, and why did you miss it?"',
      '"Show me the last 5 opportunity links saved in your WhatsApp or browser bookmarks. Which ones did you actually apply to, and why did you skip the others?"',
      '"When you look at an opportunity listing, what makes you suspect it might be a waste of time or a paid training trap?"',
    ],
    candidateSuccessMetric:
      'Validate whether batch/branch ineligibility and missed preparation windows account for >=60% of abandoned or missed opportunities.',
    decisionTriggeredByResult:
      'Refine which 3 fields appear on the compact Opportunity Card vs. inside the Detail Drawer.',
  },
  {
    id: 'val-3',
    code: 'RES-03',
    researchStatus: 'Planned (Awaiting Human Participants)',
    researchType: 'Moderated Usability Task',
    researchQuestion:
      'Can a first-time visitor understand MaukaLoop’s value proposition, set their academic stage/batch, and identify 2 genuinely eligible opportunities within 60 seconds without instructions?',
    targetParticipantProfile: '12 students across Personas A, B, C, and D who have never seen MaukaLoop before.',
    samplePromptsOrTasks: [
      'Task 1 (60-Second First Impression): "Open this link on your phone. Without signing up, find one opportunity you can apply to right now and explain out loud why you qualify."',
      'Task 2 (Eligibility Honesty Check): "Open an opportunity marked ‘Check one requirement’. Tell us what you would need to verify on the official website before applying."',
      'Task 3 (Recurring Window Check): "Find a program whose application is not open yet. Tell us when it is expected to open and whether that date is officially confirmed."',
    ],
    candidateSuccessMetric:
      '>= 85% of participants complete Task 1 in <60 seconds and 100% accurately distinguish `Officially announced` deadlines from `Historical Window` estimates.',
    decisionTriggeredByResult:
      'If any participant mistakes a historical window for a confirmed date, increase visual separation of the Recurring Program Radar.',
  },
  {
    id: 'val-4',
    code: 'RES-04',
    researchStatus: 'Planned (Awaiting Human Participants)',
    researchType: 'Moderated Usability Task',
    researchQuestion:
      'Do GATE / CSIR-NET qualified candidates (Persona E) trust our structured qualification filter and caveat language?',
    targetParticipantProfile: '6 recent GATE / CSIR-NET / NQT qualifiers.',
    samplePromptsOrTasks: [
      'Task: "Configure your Opportunity Passport with your qualified exam, inspect a government/research listing, and tell us what information is missing before you would click the official link."',
    ],
    candidateSuccessMetric: '>= 5/6 participants rate source provenance and eligibility honesty >= 4.5 / 5.',
    decisionTriggeredByResult:
      'Determine whether to add specific GATE paper code tags (CS, EC, EE, ME, BT) in Phase 2.',
  },
];
