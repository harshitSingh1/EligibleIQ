export interface CodebaseAuditFinding {
  questionNumber: number;
  auditQuestion: string;
  verifiedFinding: string;
  architecturalImplication: string;
}

export interface TaxonomyPillarGroup {
  id: string;
  pillarName: string;
  includedCategories: string[];
  strictLabellingRule: string;
  whyGroupedTogether: string;
}

export interface NavigationZoneSpec {
  id: string;
  zoneName: string;
  targetAudience: 'Students & Early-Career Users (Primary Product)' | 'Internal Product Strategy & Admin Governance';
  viewportContext: 'Desktop Top Bar & Contextual Lenses' | 'Mobile Header & Secondary Bar' | 'Strategy & Governance Sub-Bar';
  items: {
    label: string;
    targetPath: string;
    liveTab: 'discover' | 'collections' | 'tracker' | 'passport' | 'ia' | 'research' | 'competitive' | 'brand' | 'admin';
    liveLens?: 'all' | 'recommended' | 'closing_soon' | 'just_discovered' | 'first_year' | 'no_experience' | 'recurring';
    purpose: string;
    whyIncludedHere: string;
  }[];
  navigationBehaviors: {
    behaviorName: string;
    specification: string;
  }[];
}

export interface CriticalPageFlow {
  flowCode: 'Flow A' | 'Flow B' | 'Flow C' | 'Flow D' | 'Flow E' | 'Flow F' | 'Flow G';
  flowTitle: string;
  primaryPersona: string;
  entryPoint: string;
  destination: string;
  authRequirement: string;
  steps: {
    stepOrder: number;
    pageOrSurface: string;
    routePath: string;
    userAction: string;
    stateChangeAndPersistence: string;
  }[];
  recoveryAndContextPreservation: string;
  liveTestActionLabel: string;
  liveTestTarget: {
    tab: 'discover' | 'collections' | 'tracker' | 'passport' | 'ia' | 'research' | 'competitive' | 'brand' | 'admin';
    lens?: 'all' | 'recommended' | 'closing_soon' | 'just_discovered' | 'first_year' | 'no_experience' | 'recurring';
  };
}

export const CODEBASE_AUDIT_FINDINGS: CodebaseAuditFinding[] = [
  {
    questionNumber: 1,
    auditQuestion: 'Which pages and routes already exist?',
    verifiedFinding:
      'Next.js 15 App Router entry point is `app/page.tsx` (`/`), which mounts `components/OpportunityRadarApp.tsx`. Within `OpportunityRadarApp`, stateful navigation manages 4 core student product views (`discover`, `collections`, `tracker`, `passport`), 7 contextual Radar Lenses (`all`, `recommended`, `closing_soon`, `just_discovered`, `first_year`, `no_experience`, `recurring`), a slide-over Opportunity Detail Drawer (`inspectedOppId`), and the `Strategy & Governance` workspace (`research`, `competitive`, `brand`, `admin`).',
    architecturalImplication:
      'Maintain the fast, zero-reload stateful shell in `OpportunityRadarApp` while mapping every view to a canonical URL path in `/lib/route-registry.ts` so deep-linking and SEO routes are 1:1 aligned.',
  },
  {
    questionNumber: 2,
    auditQuestion: 'Which sections are genuine product experiences, and which are planning or governance studios?',
    verifiedFinding:
      'Genuine student product experiences: Opportunity Radar (`discover`), Curated Collections (`collections`), Application Tracker & Calendar (`tracker`), Opportunity Passport (`passport`), Detail Drawer, and Issue Reporting. Internal Strategy & Governance modules: Brand Strategy Studio (Prompt 2), Competitive Intelligence Studio (Prompt 3), User Research & Journey Studio (Prompt 4), Information Architecture Studio (Prompt 5), and Admin Source Verification Console.',
    architecturalImplication:
      'Keep all planning studios strictly nested inside the single `Strategy & Governance` navigation entry so the primary student navigation remains uncluttered.',
  },
  {
    questionNumber: 3,
    auditQuestion: 'Which actions work, and which are only visual prototypes?',
    verifiedFinding:
      'Working end-to-end: Keyword search, multi-facet filtering, 2-click Hero Passport & full Passport editor, deterministic `evaluateEligibility` rule engine, saving/updating stages & notes in Tracker, `.ics` calendar file download, following recurring programs, submitting new opportunities/issue reports to Firestore, and Admin moderation (`publish`, `expire`, `re-verify`, `resolve report`). Prototype-only: Outbound email/SMS/WhatsApp alert delivery (preferences persist in profile, but no external messaging gateway is wired) and local-session priority overrides inside planning tables.',
    architecturalImplication:
      'Explicitly badge prototype-only capabilities (`Digest Delivery Gateway`, `Planning Table Overrides`) so nothing is misrepresented as live backend infrastructure.',
  },
  {
    questionNumber: 4,
    auditQuestion: 'Is routing currently implemented with the Next.js App Router, Pages Router, or another mechanism?',
    verifiedFinding:
      'Next.js 15.5 App Router (`app/layout.tsx`, `app/page.tsx`) with client-side view switching inside `OpportunityRadarApp.tsx`.',
    architecturalImplication:
      'Allows instant (<16ms) preservation of search/filter/scroll context when opening the Opportunity Detail Drawer (`inspectedOppId`) without full-page reloads.',
  },
  {
    questionNumber: 5,
    auditQuestion: 'How are Opportunity Passport, feed, tracker, alerts, recurring program radar, and issue reporting connected?',
    verifiedFinding:
      'Connected via `useOpportunityRadar()` context in `components/FirebaseProvider.tsx`. Updating `profile` immediately triggers `evaluatedOpportunities` (`evaluateEligibility(opp, profile)`). Saving a card creates/updates a single canonical record in `applications` (shared by both the feed cards and the Tracker tab). Flagging a card opens the Report Modal bound to `opp.id` and writes to `reports`, which surfaces in the Admin Governance table.',
    architecturalImplication:
      'Zero duplicate data silos—Saved items and Tracker items share a single `applications` array so there is only one source of truth.',
  },
  {
    questionNumber: 6,
    auditQuestion: 'Which states persist in local storage, Firestore, or another backend?',
    verifiedFinding:
      'Dual local-first + Firestore persistence in `FirebaseProvider.tsx`: `opportunities`, `applications`, `reports`, and `users/{uid}` sync with Firestore (`ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`) and also mirror to `localStorage` (`or_profile_v1`, `or_apps_v1`, `or_opps_v1`, `or_reports_v1`) for anonymous and offline resilience.',
    architecturalImplication:
      'Anonymous students get a working Opportunity Passport and Tracker immediately without a forced signup wall.',
  },
  {
    questionNumber: 7,
    auditQuestion: 'Are there existing authentication and authorization mechanisms?',
    verifiedFinding:
      'Yes: Firebase Google Authentication (`signInWithPopup`) + deployed `firestore.rules` enforcing `isOwner(userId)` on `users/{userId}` and `isAdmin()` (`sharshitsingh007@gmail.com` or `role == "admin"`) on opportunity publication/moderation and report resolution.',
    architecturalImplication:
      'Admin moderation is genuinely protected at the Firestore database rule layer, not merely hidden in the UI.',
  },
  {
    questionNumber: 8,
    auditQuestion: 'How are mobile navigation and responsive layouts currently implemented?',
    verifiedFinding:
      'Top header (`<header>`) follows the 3-zone contract on desktop (`md:flex`) and provides a horizontally scrollable secondary navigation bar (`flex md:hidden`) on mobile viewports, paired with responsive CSS Grid (`grid-cols-1 md:grid-cols-2 lg:grid-cols-12`) across all cards and drawers.',
    architecturalImplication:
      'Preserve the single unified `<header>` and responsive drawer pattern; never add a second competing global navbar.',
  },
];

export const CATEGORY_TAXONOMY_PILLARS: TaxonomyPillarGroup[] = [
  {
    id: 'tax-pillar-1',
    pillarName: 'Pillar 1: Early-Career Employment & Internships',
    includedCategories: ['Internships', 'Jobs', 'Apprenticeships'],
    strictLabellingRule:
      'Must represent genuine work roles or statutory apprenticeships (NATS/BOAT/PSU). Compensation type must be explicitly labeled (`Stipend` or `Salary`).',
    whyGroupedTogether:
      'Serves primary active job/internship seekers (Personas B, C, D) looking for direct work experience and full-time placement.',
  },
  {
    id: 'tax-pillar-2',
    pillarName: 'Pillar 2: Public Sector, National Labs & Exam-Linked Recruitment',
    includedCategories: ['Government', 'Exam-based recruitment', 'Research'],
    strictLabellingRule:
      'Must link directly to `.gov.in`, `.nic.in`, `.ac.in`, `.res.in`, or official PSU portals and explicitly surface any mandatory exam (`GATE`, `UGC-NET / CSIR-NET`).',
    whyGroupedTogether:
      'Addresses India-specific academic and public-sector opportunities (Personas B & E) that mainstream private job boards ignore.',
  },
  {
    id: 'tax-pillar-3',
    pillarName: 'Pillar 3: Funded Fellowships, Scholarships & Cohort Programs',
    includedCategories: ['Scholarships', 'Fellowships', 'Student programs', 'Open source'],
    strictLabellingRule:
      'Must clearly distinguish non-repayable financial aid (`Grant` / `Scholarship`) and mentorship stipends (`Open source` / `Fellowship`) from standard corporate employment.',
    whyGroupedTogether:
      'High-leverage prestige and financial support programs with recurring annual windows (Personas A & B).',
  },
  {
    id: 'tax-pillar-4',
    pillarName: 'Pillar 4: Competitions, Hackathons & Virtual Skill Experiences',
    includedCategories: ['Hackathons', 'Competitions', 'Virtual experiences'],
    strictLabellingRule:
      'CRITICAL TRUST RULE: Virtual job simulations (`Virtual experiences`) must be labeled `Free Certificate / Self-Paced Simulation` and NEVER represented as real company employment or internships. Competitions must never claim guaranteed jobs.',
    whyGroupedTogether:
      'Low-barrier proof-of-work and skill-building pathways particularly valuable for First-Year (Persona A) and Second-Year (Persona B) students.',
  },
];

export const NAVIGATION_SYSTEM_SPEC: NavigationZoneSpec[] = [
  {
    id: 'nav-desktop-primary',
    zoneName: '1. Primary Student Product Navigation (Desktop Top Bar + Contextual Lenses)',
    targetAudience: 'Students & Early-Career Users (Primary Product)',
    viewportContext: 'Desktop Top Bar & Contextual Lenses',
    items: [
      {
        label: 'Opportunity Radar',
        targetPath: '/',
        liveTab: 'discover',
        liveLens: 'all',
        purpose: 'Central discovery feed with 2-click Passport, search, and 7 contextual Radar Lenses (`All`, `Recommended`, `Closing Soon`, `Just Discovered`, `First-Year Friendly`, `Zero-Experience`, `Recurring Programs`).',
        whyIncludedHere: 'Primary destination for 90%+ of student sessions.',
      },
      {
        label: 'Collections',
        targetPath: '/categories',
        liveTab: 'collections',
        purpose: 'Curated thematic packs and the 13-category taxonomy browser.',
        whyIncludedHere: 'Helps exploratory users (Personas A & B) browse by theme without knowing exact keywords.',
      },
      {
        label: 'Tracker (N)',
        targetPath: '/me/tracker',
        liveTab: 'tracker',
        purpose: 'Unified workspace combining Saved opportunities, Pipeline Stages (`Saved` → `Selected`), IST Deadline Calendar, `.ics` export, and Alert Digest controls.',
        whyIncludedHere: 'Single source of truth for personal action and deadline retention.',
      },
      {
        label: 'Opportunity Passport',
        targetPath: '/me/passport',
        liveTab: 'passport',
        purpose: 'Progressive academic & exam qualification profile powering deterministic eligibility matching.',
        whyIncludedHere: 'Core personalization engine ("Eligible based on your profile").',
      },
      {
        label: 'Strategy & Governance',
        targetPath: '/internal/information-architecture',
        liveTab: 'ia',
        purpose: 'Dedicated gateway to internal product architecture, user research, competitive intelligence, brand strategy, and admin source verification.',
        whyIncludedHere: 'Consolidates all internal studios and admin governance behind 1 clean link so student navigation stays compact (5 links total).',
      },
    ],
    navigationBehaviors: [
      {
        behaviorName: 'Search & Filter Persistence Across Detail Views',
        specification:
          'Opening an opportunity detail view (`inspectedOppId` drawer) keeps the underlying search query, category/stage/batch filters, and scroll position 100% intact.',
      },
      {
        behaviorName: 'Single Source of Truth for Saved & Tracked Items',
        specification:
          'Saving an opportunity on `/` immediately increments the `Tracker (N)` badge in the top bar—no separate disconnected "Bookmarks" vs "Tracker" silos.',
      },
    ],
  },
  {
    id: 'nav-mobile-compact',
    zoneName: '2. Mobile-First Low-Bandwidth Navigation (360px–767px Viewports)',
    targetAudience: 'Students & Early-Career Users (Primary Product)',
    viewportContext: 'Mobile Header & Secondary Bar',
    items: [
      {
        label: 'Opportunity Radar',
        targetPath: '/',
        liveTab: 'discover',
        purpose: 'Discover-first mobile feed with collapsible filter bar and 2-click Hero Passport.',
        whyIncludedHere: 'First touchpoint for students clicking WhatsApp/Telegram links on Android phones.',
      },
      {
        label: 'Collections',
        targetPath: '/categories',
        liveTab: 'collections',
        purpose: '1-tap curated packs.',
        whyIncludedHere: 'Fast mobile browsing without typing search queries.',
      },
      {
        label: 'Tracker',
        targetPath: '/me/tracker',
        liveTab: 'tracker',
        purpose: 'Mobile pipeline status updater and `.ics` phone calendar exporter.',
        whyIncludedHere: 'Quick deadline checks on the go.',
      },
      {
        label: 'Passport',
        targetPath: '/me/passport',
        liveTab: 'passport',
        purpose: 'Touch-friendly academic stage, batch, skill, and exam toggles.',
        whyIncludedHere: 'Fast profile edits.',
      },
    ],
    navigationBehaviors: [
      {
        behaviorName: 'Full-Viewport Slide-Over Detail Drawer with Back/Close Affordance',
        specification:
          'On mobile screens, the Opportunity Detail Drawer opens as a clean overlay with a sticky top close button (`X`) and bottom primary action bar (`Save` + `Official Source`).',
      },
      {
        behaviorName: 'Zero Heavy Assets on Mobile',
        specification:
          'Uses pure typography and lightweight SVG icons so navigation transitions are instantaneous on throttled hostel Wi-Fi or 4G.',
      },
    ],
  },
  {
    id: 'nav-internal-governance',
    zoneName: '3. Internal Strategy & Governance Sub-Navigation (Separated from Student Flows)',
    targetAudience: 'Internal Product Strategy & Admin Governance',
    viewportContext: 'Strategy & Governance Sub-Bar',
    items: [
      {
        label: 'Information Architecture & Sitemap Studio (Prompt 5)',
        targetPath: '/internal/information-architecture',
        liveTab: 'ia',
        purpose: 'Interactive Sitemap, Route Registry, Navigation Designer, Page Flows, and Coverage Audit.',
        whyIncludedHere: 'Governs structural coherence across all routes.',
      },
      {
        label: 'User Research & Journey Studio (Prompt 4)',
        targetPath: '/internal/user-research',
        liveTab: 'research',
        purpose: '6 Provisional Personas, JTBD, Testable User Stories, 8 Journeys, and Live Persona Simulator.',
        whyIncludedHere: 'Connects user needs to product architecture.',
      },
      {
        label: 'Competitive Intelligence & Differentiation Studio (Prompt 3)',
        targetPath: '/internal/competitive-intelligence',
        liveTab: 'competitive',
        purpose: '8 Competitor Groups, 32-Feature Matrix, Market Gaps, and Niche Wedge Strategy.',
        whyIncludedHere: 'Documents market positioning and anti-goals.',
      },
      {
        label: 'Brand Naming, Identity & Positioning Studio (Prompt 2)',
        targetPath: '/internal/brand-strategy',
        liveTab: 'brand',
        purpose: 'MaukaLoop brand scorecard, visual tokens, SVG logo system, and microcopy rules.',
        whyIncludedHere: 'Governs visual and verbal identity.',
      },
      {
        label: 'Source Verification & Admin Governance (Prompt 1)',
        targetPath: '/admin/verification-queue',
        liveTab: 'admin',
        purpose: 'Live Firestore-backed moderation table for publishing/expiring listings and resolving student issue reports.',
        whyIncludedHere: 'Operational trust & data-quality console.',
      },
    ],
    navigationBehaviors: [
      {
        behaviorName: 'Clean Separation from Student Discovery',
        specification:
          'All 5 internal/admin modules live inside the `Strategy & Governance` sub-bar so students browsing `/` are never confused by product-planning tables.',
      },
    ],
  },
];

export const CRITICAL_PAGE_FLOWS: CriticalPageFlow[] = [
  {
    flowCode: 'Flow A',
    flowTitle: 'Anonymous Discovery to Official Source (Zero Signup Wall)',
    primaryPersona: 'Persona A (First-Year) & Persona C (Final-Year)',
    entryPoint: 'Direct landing on `/` (or shared peer link)',
    destination: 'External canonical Official Application Portal (`.gov.in`, `.ac.in`, employer ATS)',
    authRequirement: 'None (100% Anonymous)',
    steps: [
      {
        stepOrder: 1,
        pageOrSurface: 'Home / Opportunity Radar',
        routePath: '/',
        userAction: 'Lands on `/` and selects Academic Stage + Graduation Batch in the 2-click Hero Passport.',
        stateChangeAndPersistence: 'Updates `profile.academicStage` and `profile.graduationYear` in `localStorage`; recalculates all card eligibility badges.',
      },
      {
        stepOrder: 2,
        pageOrSurface: 'Filtered Opportunity Feed',
        routePath: '/',
        userAction: 'Clicks an opportunity card marked "Eligible based on your profile".',
        stateChangeAndPersistence: 'Sets `inspectedOppId` and opens the Detail Drawer while preserving feed scroll and active filters.',
      },
      {
        stepOrder: 3,
        pageOrSurface: 'Opportunity Detail Drawer',
        routePath: '/opportunities/[slug]',
        userAction: 'Reviews rule-by-rule eligibility audit, `Last Checked` date, and clicks `Official Source`.',
        stateChangeAndPersistence: 'Opens canonical external URL in a new tab with zero intermediary ad walls or signup prompts.',
      },
    ],
    recoveryAndContextPreservation:
      'Closing the Detail Drawer returns the user to the exact scroll position and filter state in `/`.',
    liveTestActionLabel: 'Test Flow A in Live Radar',
    liveTestTarget: { tab: 'discover', lens: 'all' },
  },
  {
    flowCode: 'Flow B',
    flowTitle: 'Progressive Personalization via Opportunity Passport',
    primaryPersona: 'Persona B (Second-Year) & Persona E (Exam-Qualified)',
    entryPoint: 'Opportunity Radar (`/`) → `Opportunity Passport` (`/me/passport`)',
    destination: 'Personalized Recommended Feed (`/?lens=recommended`)',
    authRequirement: 'Local-First (`localStorage`) + Optional Google Auth Sync',
    steps: [
      {
        stepOrder: 1,
        pageOrSurface: 'Opportunity Radar Hero',
        routePath: '/',
        userAction: 'Clicks `Edit Passport →` or top nav `Opportunity Passport`.',
        stateChangeAndPersistence: 'Switches view to `/me/passport` (`activeTab === "passport"`).',
      },
      {
        stepOrder: 2,
        pageOrSurface: 'Opportunity Passport Workspace',
        routePath: '/me/passport',
        userAction: 'Configures Degree, Branch, Qualified Exams (`GATE` / `TCS NQT`), and Skills.',
        stateChangeAndPersistence: 'Persists to `localStorage` (`or_profile_v1`) and Firestore `users/{uid}` if authenticated; live match counter updates.',
      },
      {
        stepOrder: 3,
        pageOrSurface: 'Recommended Opportunity Radar',
        routePath: '/',
        userAction: 'Returns to `Opportunity Radar` with the `Recommended` lens active.',
        stateChangeAndPersistence: 'Incompatible listings are filtered out; matching cards show exact matched rules.',
      },
    ],
    recoveryAndContextPreservation:
      'Editing graduation batch or branch never deletes previously saved Tracker items.',
    liveTestActionLabel: 'Open Live Opportunity Passport',
    liveTestTarget: { tab: 'passport' },
  },
  {
    flowCode: 'Flow C',
    flowTitle: 'External Application Tracking & Calendar Export (.ics)',
    primaryPersona: 'Persona C (Final-Year) & Persona D (Recent Graduate)',
    entryPoint: 'Opportunity Card / Detail Drawer (`/opportunities/[slug]`)',
    destination: 'Application Tracker & Calendar (`/me/tracker`)',
    authRequirement: 'Local-First (`localStorage`) + Optional Google Auth Sync',
    steps: [
      {
        stepOrder: 1,
        pageOrSurface: 'Opportunity Card or Detail Drawer',
        routePath: '/opportunities/[slug]',
        userAction: 'Clicks `Save` (or selects initial stage `Preparing` / `Applied`).',
        stateChangeAndPersistence: 'Upserts canonical record in `applications` (`or_apps_v1` / Firestore); increments top nav `Tracker (N)` counter.',
      },
      {
        stepOrder: 2,
        pageOrSurface: 'Application Tracker Workspace',
        routePath: '/me/tracker',
        userAction: 'Moves stage through `Saved → Preparing → Applied → Assessment → Interview → Outcome` and adds personal notes.',
        stateChangeAndPersistence: 'Updates existing application record (never creates duplicate rows for the same `opportunityId`).',
      },
      {
        stepOrder: 3,
        pageOrSurface: 'Tracker Calendar & Alert Controls',
        routePath: '/me/tracker',
        userAction: 'Clicks `Export .ics Calendar` and sets Digest Frequency.',
        stateChangeAndPersistence: 'Downloads standard `.ics` calendar file with official URLs embedded in event descriptions.',
      },
    ],
    recoveryAndContextPreservation:
      'If an opportunity’s deadline passes later, it is hidden from `/` discovery but retained in `/me/tracker` marked `Deadline passed` so user notes are preserved.',
    liveTestActionLabel: 'Open Live Application Tracker',
    liveTestTarget: { tab: 'tracker' },
  },
  {
    flowCode: 'Flow D',
    flowTitle: 'Recurring Program Preparation Window to Active Cycle',
    primaryPersona: 'Persona A (First-Year) & Persona B (Second-Year)',
    entryPoint: 'Opportunity Radar → `Recurring Programs` Lens (`/recurring-programs`)',
    destination: 'Followed Program Watchlist & Preparation Checklist',
    authRequirement: 'Local-First (`localStorage`) + Optional Google Auth Sync',
    steps: [
      {
        stepOrder: 1,
        pageOrSurface: 'Recurring Program Radar',
        routePath: '/recurring-programs',
        userAction: 'Activates `Recurring Programs` lens on `/` and inspects annual cohorts (GSoC, STEP, IASc Fellowship, SIH).',
        stateChangeAndPersistence: 'Renders historical opening window with explicit `Estimated from historical cycle` caveat.',
      },
      {
        stepOrder: 2,
        pageOrSurface: 'Recurring Program Card',
        routePath: '/recurring-programs',
        userAction: 'Reviews the 3-step `Preparation Checklist` and clicks `Follow Cycle`.',
        stateChangeAndPersistence: 'Saves program ID to `profile.followedPrograms`.',
      },
    ],
    recoveryAndContextPreservation:
      'Never represents historical window months as confirmed official deadlines.',
    liveTestActionLabel: 'Open Recurring Program Radar',
    liveTestTarget: { tab: 'discover', lens: 'recurring' },
  },
  {
    flowCode: 'Flow E',
    flowTitle: 'Closed-Loop Trust, Issue Reporting & Admin Moderation',
    primaryPersona: 'All Students → Platform Administrator',
    entryPoint: 'Flag Icon (`Report Issue`) on any Opportunity Card / Drawer (`/report-issue`)',
    destination: 'Admin Verification & Moderation Queue (`/admin/verification-queue`)',
    authRequirement: 'Public for Reporting · Authenticated Admin (`isAdmin()`) for Moderation',
    steps: [
      {
        stepOrder: 1,
        pageOrSurface: 'Opportunity Card / Detail Drawer',
        routePath: '/report-issue',
        userAction: 'Clicks Flag icon, selects reason (`Broken link`, `Wrong deadline`, `Suspicious organization`), and submits.',
        stateChangeAndPersistence: 'Writes report record to Firestore `reports` collection (`status: "open"`).',
      },
      {
        stepOrder: 2,
        pageOrSurface: 'Admin Verification & Governance Console',
        routePath: '/admin/verification-queue',
        userAction: 'Admin inspects the open report, checks the external URL, and clicks `Mark Expired` (or `Re-verify Today`) and `Mark Resolved`.',
        stateChangeAndPersistence: 'Updates `opp.status` / `opp.lastChecked` and `report.status` in Firestore.',
      },
    ],
    recoveryAndContextPreservation:
      'Expiring a listing immediately removes it from public discovery (`/`) while preserving any student’s existing saved Tracker notes.',
    liveTestActionLabel: 'Open Admin Verification Console',
    liveTestTarget: { tab: 'admin' },
  },
  {
    flowCode: 'Flow F',
    flowTitle: 'Peer Sharing & Deep-Link Context Preservation',
    primaryPersona: 'College Coding Club Leads, Class Representatives & Peers',
    entryPoint: 'Opportunity Detail Drawer or Curated Collection (`/categories`)',
    destination: 'Recipient opens MaukaLoop without a signup wall',
    authRequirement: 'None (100% Public)',
    steps: [
      {
        stepOrder: 1,
        pageOrSurface: 'Opportunity Detail Drawer / Collection',
        routePath: '/opportunities/[slug]',
        userAction: 'Student copies or shares an opportunity or curated collection with classmates on WhatsApp/Telegram.',
        stateChangeAndPersistence: 'Stable opportunity ID (`opp.id`) ensures link stability even if title text is refined.',
      },
      {
        stepOrder: 2,
        pageOrSurface: 'Recipient Landing View',
        routePath: '/',
        userAction: 'Classmate opens the link on mobile, inspects source provenance and deadline, and checks eligibility for their own batch.',
        stateChangeAndPersistence: 'Zero login wall; recipient can immediately adjust Stage/Batch in 2 clicks.',
      },
    ],
    recoveryAndContextPreservation:
      'If a shared opportunity has expired by the time a classmate clicks it, the system clearly indicates `Deadline passed` and suggests active opportunities in the same category.',
    liveTestActionLabel: 'Open Curated Collections',
    liveTestTarget: { tab: 'collections' },
  },
  {
    flowCode: 'Flow G',
    flowTitle: 'Internal Strategy & Persona Simulation Loop',
    primaryPersona: 'Product Architect, UX Researcher & Engineering Team',
    entryPoint: 'Top Nav `Strategy & Governance` (`/internal/*`)',
    destination: 'Live Opportunity Radar (`/`) configured with simulated Persona Passport',
    authRequirement: 'Internal Planning Studio (Session State)',
    steps: [
      {
        stepOrder: 1,
        pageOrSurface: 'Strategy & Governance → User Research & Journey Studio',
        routePath: '/internal/user-research',
        userAction: 'Selects any of the 6 Provisional Personas (A–F) and clicks `Simulate Persona in Live Opportunity Radar`.',
        stateChangeAndPersistence: 'Calls `handleApplyPersonaPreset`, updating `profile` with that persona’s exact stage, batch, degree, branch, skills, and exams.',
      },
      {
        stepOrder: 2,
        pageOrSurface: 'Live Opportunity Radar (`Recommended` Lens)',
        routePath: '/',
        userAction: 'Verifies how the live discovery feed, eligibility badges, and audience messaging adapt to that persona.',
        stateChangeAndPersistence: 'User can return to `Strategy & Governance` in 1 click to test another persona or inspect the IA Studio.',
      },
    ],
    recoveryAndContextPreservation:
      'Preserves full working integration across Prompts 1, 2, 3, 4, and 5.',
    liveTestActionLabel: 'Open User Research & Persona Simulator',
    liveTestTarget: { tab: 'research' },
  },
];

export const SEO_AND_SHARING_POLICY = [
  {
    surface: 'Homepage (`/`) & Core Discovery Lenses (`/closing-soon`, `/recurring-programs`, `/categories`)',
    indexPolicy: 'INDEX, FOLLOW',
    rationale:
      'High-intent evergreen entry points for Indian students searching for verified internships, fellowships, scholarships, and recurring program calendars.',
  },
  {
    surface: 'Active Opportunity Detail Pages (`/opportunities/[slug]`)',
    indexPolicy: 'INDEX WHILE ACTIVE → NOINDEX ON EXPIRATION → HTTP 410 ON FRAUD TAKEDOWN',
    rationale:
      'Prevents search engines from sending students to expired off-campus drives months after they close (a major failure mode of legacy fresher blogs), while preserving internal Tracker records for users who already saved them.',
  },
  {
    surface: 'Personal User Workspace (`/me/passport`, `/me/tracker`)',
    indexPolicy: 'NOINDEX, NOFOLLOW (Private)',
    rationale:
      'Contains personal academic profile preferences, saved applications, and interview notes. Never exposed to search crawlers or public URLs.',
  },
  {
    surface: 'Administrative Console (`/admin/*`) & Strategy Studios (`/internal/*`)',
    indexPolicy: 'NOINDEX, NOFOLLOW (Restricted / Internal)',
    rationale:
      'Internal product-planning studios and moderation queues must never pollute public student search results. Admin mutations are protected by Firestore RBAC (`isAdmin()`).',
  },
];
