export type SitemapGroup =
  | 'Public & Trust Pages'
  | 'Opportunity Discovery & Taxonomy'
  | 'User Workspace (/me)'
  | 'Administrative Console (/admin)'
  | 'Partners & Institutions (/partners)'
  | 'Strategy & Governance Studios (/internal)';

export type RouteAccessLevel =
  | 'Public (Anonymous Allowed)'
  | 'Progressive Workspace (Local-First + Optional Google Auth Sync)'
  | 'Authenticated Admin (Firestore RBAC isAdmin)'
  | 'Authenticated Institutional Partner (Deferred RBAC)'
  | 'Internal Planning Studio (Non-Student Product Strategy)';

export type RouteMvpStatus =
  | 'Existing & Verified in App'
  | 'Implemented Now (Prompt 5)'
  | 'Interactive Prototype Only'
  | 'Deferred (Post-MVP)';

export type SeoIndexability =
  | 'Indexable (Public Canonical)'
  | 'Conditional Index (NoIndex on Expire / 410 on Fraud)'
  | 'NoIndex (Private Workspace / Admin / Internal Studio)';

export type PageTemplateType =
  | 'Discovery Feed + Filter Shell'
  | 'Contextual Detail Drawer / Canonical Share View'
  | 'Taxonomy & Cohort Landing'
  | 'Personal Workspace & Tracker'
  | 'Public Trust & Policy Document'
  | 'Admin Verification Queue & Form'
  | 'Institutional Partner Portal'
  | 'Internal Strategy & Governance Studio';

export interface RouteRegistryEntry {
  id: string;
  pageName: string;
  path: string;
  currentAppImplementation: {
    mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp' | 'Proposed Next.js Route (Mapped in IA Studio)';
    liveViewTarget?: {
      tab:
        | 'discover'
        | 'collections'
        | 'tracker'
        | 'passport'
        | 'design'
        | 'ia'
        | 'research'
        | 'competitive'
        | 'brand'
        | 'ingestion'
        | 'admin';
      lens?: 'all' | 'recommended' | 'closing_soon' | 'just_discovered' | 'first_year' | 'no_experience' | 'recurring';
      openDrawerId?: string;
    };
    implementationNote: string;
  };
  sitemapGroup: SitemapGroup;
  pageTemplate: PageTemplateType;
  purpose: string;
  userNeedSolved: string;
  primaryTask: string;
  primaryUser: string;
  accessLevel: RouteAccessLevel;
  parentRoute: string | null;
  breadcrumb: string[];
  entryPoints: string[];
  outgoingLinks: string[]; // Must reference valid paths in ROUTE_REGISTRY
  mainActions: string[];
  informationHierarchy: {
    primaryVisible: string[];
    progressiveDisclosure: string[];
  };
  emptyLoadingErrorStates: {
    emptyState: string;
    loadingState: string;
    errorOrUnavailableState: string;
  };
  mvpStatus: RouteMvpStatus;
  seoIndexability: SeoIndexability;
  seoAndSharingPolicy: string;
  dataDependencies: string[];
  analyticsEvents: string[];
  accessibilityRequirements: string[];
  unresolvedQuestions: string[];
}

export const ROUTE_REGISTRY: RouteRegistryEntry[] = [
  // ===========================================================================
  // GROUP 1: OPPORTUNITY DISCOVERY & TAXONOMY
  // ===========================================================================
  {
    id: 'rt-home-radar',
    pageName: 'Home & Opportunity Radar Feed',
    path: '/',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'discover', lens: 'all' },
      implementationNote:
        'Live at root `/` via `app/page.tsx` → `OpportunityRadarApp` (`activeTab === "discover"`). Preserves search, filters, and Passport state.',
    },
    sitemapGroup: 'Opportunity Discovery & Taxonomy',
    pageTemplate: 'Discovery Feed + Filter Shell',
    purpose:
      'Opportunity-first landing page giving anonymous and returning visitors immediate access to verified opportunities, 2-click stage/batch personalization, and multi-facet filtering.',
    userNeedSolved: 'Find relevant, open opportunities immediately without hitting a signup wall.',
    primaryTask: 'Scan, filter by academic stage/batch/category, inspect eligibility, and save or apply.',
    primaryUser: 'All Personas (A–F), anonymous visitors, and returning students',
    accessLevel: 'Public (Anonymous Allowed)',
    parentRoute: null,
    breadcrumb: ['Home (Opportunity Radar)'],
    entryPoints: ['Direct URL `/`', 'Shared WhatsApp/Telegram links', 'Top Brand Wordmark'],
    outgoingLinks: [
      '/opportunities/[slug]',
      '/categories',
      '/closing-soon',
      '/recurring-programs',
      '/me/passport',
      '/me/tracker',
      '/report-issue',
    ],
    mainActions: [
      'Adjust 2-Click Hero Passport (Academic Stage + Graduation Batch)',
      'Search by keyword (organization, role, skill, exam)',
      'Filter by Category, Stage, Batch, Work Mode, and Eligibility status',
      'Inspect Opportunity Detail Drawer without losing scroll/filter context',
      'Save opportunity to Tracker or open canonical Official Source URL',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Title & Organization',
        'Explicit Category & Compensation Type badge',
        'Plain-Language Eligibility status (`Eligible based on your profile`, `Check one requirement`, `Not eligible`)',
        'Deadline & Urgency Countdown (`Officially announced` vs `Rolling`)',
        'Source Classification (`Official source`) & `Last Checked` date',
      ],
      progressiveDisclosure: [
        'Rule-by-rule eligibility audit inside Detail Drawer',
        'Full skill list & required exam caveats',
        'Issue reporting modal',
      ],
    },
    emptyLoadingErrorStates: {
      emptyState:
        'Plain-language message showing which active filter excluded results + 1-click "Reset Filters" button.',
      loadingState:
        'Immediate render from pre-seeded catalog while Firestore snapshot syncs in background.',
      errorOrUnavailableState:
        'Graceful fallback to local cached catalog if Firestore network connection drops.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'Indexable (Public Canonical)',
    seoAndSharingPolicy:
      'Primary canonical landing page. OpenGraph metadata synced in `app/layout.tsx` and `metadata.json`.',
    dataDependencies: ['Firestore `opportunities` (`status == "published"`)', 'Local/Firestore `profile`'],
    analyticsEvents: ['feed_filter_applied', 'hero_passport_stage_changed', 'opportunity_drawer_opened'],
    accessibilityRequirements: [
      'Keyboard-navigable filter selects with explicit labels',
      'Status badges pair color with icon + plain-English text',
    ],
    unresolvedQuestions: [
      'Should `/` default to the "Recommended" lens once a user has configured their Opportunity Passport in a prior session?',
    ],
  },
  {
    id: 'rt-opportunity-detail',
    pageName: 'Opportunity Detail View (Drawer & Shareable Permalink)',
    path: '/opportunities/[slug]',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'discover', lens: 'all', openDrawerId: 'opp-isro-nrsc-2026' },
      implementationNote:
        'Currently implemented as a context-preserving slide-over Detail Drawer (`inspectedOppId`) so users never lose their search/filter state. Stable IDs (`opp.id`) prevent broken references when titles change.',
    },
    sitemapGroup: 'Opportunity Discovery & Taxonomy',
    pageTemplate: 'Contextual Detail Drawer / Canonical Share View',
    purpose:
      'Provide complete rule-by-rule eligibility transparency, source provenance, deadline confidence, and direct official-source routing for a single opportunity.',
    userNeedSolved: 'Know exactly why I match, what I must verify before applying, and whether the link is legitimate.',
    primaryTask: 'Verify eligibility rules, save to Tracker, or open the official application portal.',
    primaryUser: 'All Personas (A–F) and recipients of shared links',
    accessLevel: 'Public (Anonymous Allowed)',
    parentRoute: '/',
    breadcrumb: ['Home (Opportunity Radar)', 'Opportunity Details'],
    entryPoints: ['Opportunity Card click in `/`', 'Shared deep link', 'Tracker item inspection'],
    outgoingLinks: ['/', '/me/tracker', '/me/passport', '/report-issue'],
    mainActions: [
      'Open Official Source URL in new tab (`rel="noopener noreferrer"`)',
      'Save / Update stage in Application Tracker',
      'Report broken link, wrong deadline, or suspicious listing',
      'Hide opportunity from personal feed',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Title, Organization, Category, Location, Work Mode',
        'Compensation amount & type (`Stipend`, `Salary`, `Grant`, `Free Certificate`)',
        'Plain-Language Eligibility Summary & Rule-by-Rule Breakdown',
        'Official Deadline, Deadline Type, and Last-Checked Timestamp',
        'Canonical Official Application CTA',
      ],
      progressiveDisclosure: [
        'Issue Report Modal',
        'Related / Same-Category Opportunities',
      ],
    },
    emptyLoadingErrorStates: {
      emptyState: 'N/A (Always bound to a specific opportunity ID).',
      loadingState: 'Instant open from in-memory record; skeleton if fetched via direct permalink.',
      errorOrUnavailableState:
        'If expired: displays "This opportunity’s deadline has passed" while preserving saved Tracker notes. If removed for fraud: HTTP 410 Gone / explicit takedown notice.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'Conditional Index (NoIndex on Expire / 410 on Fraud)',
    seoAndSharingPolicy:
      'Use stable `id` + readable slug (`/opportunities/isro-nrsc-research-2026--opp-isro-nrsc-2026`). Auto-switch meta robots to `noindex` once deadline expires so search engines do not serve stale links.',
    dataDependencies: ['`opportunities` record by stable ID', '`evaluateEligibility(opp, profile)`'],
    analyticsEvents: ['official_source_clicked', 'opportunity_saved_from_drawer', 'issue_report_opened'],
    accessibilityRequirements: [
      'Escape key and backdrop click close the detail drawer',
      'Focus returns to the triggering opportunity card on close',
    ],
    unresolvedQuestions: [
      'When Next.js dynamic route `/opportunities/[slug]` is added alongside the drawer, use Intercepting Routes `(.)opportunities/[slug]` so feed clicks open the drawer while direct URL hits render the full page.',
    ],
  },
  {
    id: 'rt-categories-hub',
    pageName: 'Curated Collections & Category Taxonomy Hub',
    path: '/categories',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'collections' },
      implementationNote:
        'Live under the `Collections` tab (`activeTab === "collections"`) and Category filter facet in `OpportunityRadarApp`.',
    },
    sitemapGroup: 'Opportunity Discovery & Taxonomy',
    pageTemplate: 'Taxonomy & Cohort Landing',
    purpose:
      'Organize the 13 opportunity types into high-signal student collections (First-Year Friendly, High-Signal Research & Fellowships, Government & Exam Recruitment, Off-Campus Tech Drives) without cluttering the top nav with 13 separate links.',
    userNeedSolved: 'Browse curated thematic groups when I do not know which specific keyword to search.',
    primaryTask: 'Select a curated collection or category pillar and inspect matching opportunities.',
    primaryUser: 'Persona A (First-Year Explorer) & Persona B (Second-Year Builder)',
    accessLevel: 'Public (Anonymous Allowed)',
    parentRoute: '/',
    breadcrumb: ['Home (Opportunity Radar)', 'Collections & Categories'],
    entryPoints: ['Top Nav `Collections`', 'Category badge click on any card'],
    outgoingLinks: ['/', '/opportunities/[slug]', '/recurring-programs'],
    mainActions: [
      'Switch between Curated Collections',
      'Filter by specific Taxonomy Category',
      'Save collection items to Tracker',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Collection Title, Target Audience, and Verification Rationale',
        'Category Definition Banner (e.g., distinguishing Virtual Simulations from Paid Internships)',
        'Matching Active Opportunities',
      ],
      progressiveDisclosure: ['Individual Opportunity Detail Drawer'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Displays when a category has 0 currently open listings + link to Recurring Program Radar.',
      loadingState: 'Instant switch across pre-loaded collections.',
      errorOrUnavailableState: 'Fallback to all active opportunities.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'Indexable (Public Canonical)',
    seoAndSharingPolicy:
      'Index only the 5 high-intent consolidated category pillars; avoid generating thin pages for empty tag combinations.',
    dataDependencies: ['`CURATED_COLLECTIONS`', '`OPPORTUNITY_CATEGORIES`', '`opportunities`'],
    analyticsEvents: ['collection_selected', 'category_pillar_viewed'],
    accessibilityRequirements: ['Clear ARIA current state on selected collection button'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-closing-soon',
    pageName: 'Closing-Soon Urgency Radar (72h & 7d Deadlines)',
    path: '/closing-soon',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'discover', lens: 'closing_soon' },
      implementationNote:
        'Live via the `Closing Soon` radar lens (`activeLens === "closing_soon"`) in `OpportunityRadarApp`.',
    },
    sitemapGroup: 'Opportunity Discovery & Taxonomy',
    pageTemplate: 'Discovery Feed + Filter Shell',
    purpose:
      'Dedicated high-urgency view surfacing opportunities whose official deadline closes within 7 days, sorted by days remaining.',
    userNeedSolved: 'Tell me what is closing this week so I can prioritize urgent applications today.',
    primaryTask: 'Review closing-soon eligible opportunities and apply before the window shuts.',
    primaryUser: 'Persona B (Second-Year), Persona C (Final-Year), Persona D (Graduate)',
    accessLevel: 'Public (Anonymous Allowed)',
    parentRoute: '/',
    breadcrumb: ['Home (Opportunity Radar)', 'Closing Soon'],
    entryPoints: ['Radar Lens `Closing Soon`', 'Hero Urgency Summary counter'],
    outgoingLinks: ['/', '/opportunities/[slug]', '/me/tracker'],
    mainActions: ['Sort by closest deadline', 'Filter by Eligible Only', 'Open Official Source immediately'],
    informationHierarchy: {
      primaryVisible: [
        'Days Remaining badge (`Closes in 2 days` / `Closes tomorrow`)',
        'Deadline Type (`Officially announced` vs `Extended`)',
        'Eligibility status for current Passport',
      ],
      progressiveDisclosure: ['Detail Drawer & required skills check'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'If 0 items close within 7 days, shows upcoming deadlines in the next 14–30 days.',
      loadingState: 'Instant lens toggle.',
      errorOrUnavailableState: 'N/A.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'Indexable (Public Canonical)',
    seoAndSharingPolicy: 'High-utility shareable link for college WhatsApp groups ("Closing This Week").',
    dataDependencies: ['`getDeadlineMetrics(opp.deadline).isClosingSoon`'],
    analyticsEvents: ['closing_soon_lens_activated'],
    accessibilityRequirements: ['Urgency badges use `font-mono tabular-nums` and high-contrast amber/red text'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-recurring-programs',
    pageName: 'Recurring Program & Preparation Window Radar',
    path: '/recurring-programs',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'discover', lens: 'recurring' },
      implementationNote:
        'Live via the `Recurring Programs` lens (`activeLens === "recurring"`) and `RECURRING_PROGRAMS` registry in `OpportunityRadarApp`.',
    },
    sitemapGroup: 'Opportunity Discovery & Taxonomy',
    pageTemplate: 'Taxonomy & Cohort Landing',
    purpose:
      'Track prestigious annual cohorts (GSoC, Google STEP, IASc Summer Research Fellowship, Smart India Hackathon) 30–90 days before applications open, with clear historical-cycle caveats and preparation checklists.',
    userNeedSolved: 'Know what to prepare (LoR, NOC, GitHub PRs) before a short annual application window opens.',
    primaryTask: 'Inspect historical opening windows, review preparation checklists, and click "Follow Cycle".',
    primaryUser: 'Persona A (First-Year Explorer) & Persona B (Second-Year Builder)',
    accessLevel: 'Public (Anonymous Allowed)',
    parentRoute: '/',
    breadcrumb: ['Home (Opportunity Radar)', 'Recurring Programs'],
    entryPoints: ['Radar Lens `Recurring Programs`', 'Collections tab'],
    outgoingLinks: ['/', '/me/passport', '/me/tracker'],
    mainActions: [
      'Follow / Unfollow Recurring Program Cycle',
      'Inspect 3-step Preparation Checklist',
      'Open official program homepage to review past cohorts',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Program Title, Organizer, and Typical Stipend/Benefit',
        'Explicit Caveat Badge: `Estimated from historical cycle (Not a confirmed future date)`',
        'Typical Application Window vs. Recommended Preparation Window',
        'Actionable Preparation Checklist',
      ],
      progressiveDisclosure: ['Official past-cohort archive link'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Displays full annual calendar across Q1–Q4.',
      loadingState: 'Instant render from `RECURRING_PROGRAMS`.',
      errorOrUnavailableState: 'N/A.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'Indexable (Public Canonical)',
    seoAndSharingPolicy:
      'Evergreen SEO asset for queries like "When does IASc Summer Research Fellowship open" or "Google STEP India preparation".',
    dataDependencies: ['`RECURRING_PROGRAMS`', '`profile.followedPrograms`'],
    analyticsEvents: ['recurring_program_followed', 'prep_checklist_viewed'],
    accessibilityRequirements: [
      'Clear non-deceptive label distinguishing historical estimates from confirmed deadlines',
    ],
    unresolvedQuestions: [],
  },

  // ===========================================================================
  // GROUP 2: USER WORKSPACE (/me/*)
  // ===========================================================================
  {
    id: 'rt-me-passport',
    pageName: 'Opportunity Passport (Progressive Eligibility Profile)',
    path: '/me/passport',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'passport' },
      implementationNote:
        'Live under the `Opportunity Passport` tab (`activeTab === "passport"`). Persists to `localStorage` (`or_profile_v1`) and syncs to Firestore `users/{uid}` when signed in.',
    },
    sitemapGroup: 'User Workspace (/me)',
    pageTemplate: 'Personal Workspace & Tracker',
    purpose:
      'Allow users to configure and edit the academic and qualification attributes that power deterministic rule-by-rule eligibility matching—without collecting sensitive personal data.',
    userNeedSolved: 'Tell MaukaLoop my stage, batch, degree, branch, skills, and exams once so every listing shows why I qualify.',
    primaryTask: 'Update academic stage, graduation year, degree, branch, skills, and qualified exams.',
    primaryUser: 'All Personas (A–F)',
    accessLevel: 'Progressive Workspace (Local-First + Optional Google Auth Sync)',
    parentRoute: '/',
    breadcrumb: ['Home (Opportunity Radar)', 'Opportunity Passport'],
    entryPoints: ['Top Nav `Opportunity Passport`', 'Hero `Edit Passport →` link'],
    outgoingLinks: ['/', '/me/tracker'],
    mainActions: [
      'Select Academic Stage & Graduation Year (Batch)',
      'Select Degree Program & enter Branch/Specialization',
      'Set Prior Full-Time Experience (Months)',
      'Toggle Qualified National Examinations (`GATE`, `UGC-NET / CSIR-NET`, `TCS NQT`, `CAT`, `JEE`)',
      'Add/Remove Technical & Domain Skills (max 20) and Preferred Categories',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Live Eligibility Impact Counter (`X Eligible · Y Potential Matches`)',
        '01. Academic & Degree Credentials',
        '02. Qualified National Examinations',
        '03. Skills & Opportunity Interests',
      ],
      progressiveDisclosure: ['Hidden Opportunities reset control'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Pre-populated with sensible student defaults so the user can test immediately.',
      loadingState: 'Loads synchronously from `localStorage`, then merges Firestore `users/{uid}`.',
      errorOrUnavailableState: 'If Firestore write fails, retains changes in `localStorage` and shows toast.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Private user workspace (`noindex, nofollow`). Never expose user profile URLs publicly.',
    dataDependencies: ['`profile` state in `FirebaseProvider.tsx`', 'Firestore `users/{uid}`'],
    analyticsEvents: ['passport_updated', 'exam_qualification_toggled'],
    accessibilityRequirements: ['Explicit `<label>` on every form control; keyboard-accessible skill & exam pills'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-me-tracker',
    pageName: 'Unified Application Tracker, Calendar & Alert Controls',
    path: '/me/tracker',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'tracker' },
      implementationNote:
        'Live under the `Tracker` tab (`activeTab === "tracker"`). Consolidates Saved items, Pipeline Stages (`Saved` → `Selected/Rejected/Withdrawn`), Deadline Calendar, `.ics` export, and Digest Controls in one unified workspace to avoid fragmented tabs.',
    },
    sitemapGroup: 'User Workspace (/me)',
    pageTemplate: 'Personal Workspace & Tracker',
    purpose:
      'Single source of truth for all saved and tracked opportunities across external portals, paired with `.ics` calendar export and digest frequency preferences.',
    userNeedSolved: 'Remember which external opportunities I saved or applied to, record notes, and never miss a deadline.',
    primaryTask: 'Update application stage (`Saved → Preparing → Applied → Assessment → Interview → Outcome`), add notes, and export `.ics` calendar.',
    primaryUser: 'Persona B (Second-Year), Persona C (Final-Year), Persona D (Graduate)',
    accessLevel: 'Progressive Workspace (Local-First + Optional Google Auth Sync)',
    parentRoute: '/',
    breadcrumb: ['Home (Opportunity Radar)', 'Application Tracker'],
    entryPoints: ['Top Nav `Tracker (N)`', 'Hero `Get personalized alerts` CTA', 'Card `Save` action'],
    outgoingLinks: ['/', '/opportunities/[slug]', '/me/passport'],
    mainActions: [
      'Update Application Stage manually (`Saved`, `Preparing`, `Applied`, `Assessment`, `Interview`, `Selected`, `Rejected`, `Withdrawn`)',
      'Edit personal preparation / interview notes per application',
      'Download RFC-5545 `.ics` Calendar file for all tracked deadlines',
      'Configure Digest Frequency (`Daily`, `Weekly`, `Closing Soon Only`, `Paused`) & Quiet Hours',
      'Remove item from Tracker',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Stage Summary Counters',
        'Tracked Applications Table with manual stage selector, notes, and `Deadline passed` preservation',
        'Chronological Opportunity Calendar (IST)',
        'Mauka Alerts & Digest Controls',
      ],
      progressiveDisclosure: ['Direct jump back to Opportunity Detail Drawer'],
    },
    emptyLoadingErrorStates: {
      emptyState:
        'Actionable empty state explaining how to save opportunities from the Radar + option to export `.ics` of all currently eligible deadlines.',
      loadingState: 'Loads from `localStorage` (`or_apps_v1`) and Firestore `applications`.',
      errorOrUnavailableState:
        'Explicitly notes that external ATS statuses are updated manually by the user and that outbound email/WhatsApp dispatch requires backend gateway configuration.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Private user workspace (`noindex, nofollow`).',
    dataDependencies: ['`applications` collection in Firestore / `localStorage`', '`profile.digestFrequency`'],
    analyticsEvents: ['tracker_stage_updated', 'calendar_ics_exported', 'digest_frequency_updated'],
    accessibilityRequirements: ['Accessible select controls for stage changes; clear status labels'],
    unresolvedQuestions: [
      'Architectural Decision: Rather than splitting `/me/saved`, `/me/tracker`, `/me/calendar`, and `/me/alerts` into 4 separate thin pages that force context switching, the MVP consolidates them into `/me/tracker` as a single cohesive workspace.',
    ],
  },

  // ===========================================================================
  // GROUP 3: PUBLIC & TRUST PAGES
  // ===========================================================================
  {
    id: 'rt-public-trust',
    pageName: 'Trust, Verification & Eligibility Methodology',
    path: '/trust',
    currentAppImplementation: {
      mechanism: 'Proposed Next.js Route (Mapped in IA Studio)',
      liveViewTarget: { tab: 'admin' },
      implementationNote:
        'Verification methodology and source classification rules are currently surfaced inside the Opportunity Detail Drawer and the Verification & Governance console; standalone public `/trust` route is specified for SEO/public footer link.',
    },
    sitemapGroup: 'Public & Trust Pages',
    pageTemplate: 'Public Trust & Policy Document',
    purpose:
      'Explain in plain language how MaukaLoop classifies sources (`Official source`, `Authorized partner`, `Trusted third-party`), what `Last Checked` means, how deterministic eligibility works, and our zero-fee / anti-scam constitution.',
    userNeedSolved: 'Understand why MaukaLoop is safer than ad-heavy fresher blogs and what I must still verify myself.',
    primaryTask: 'Read verification standards, eligibility label definitions, and privacy commitments.',
    primaryUser: 'First-time students, parents, and college placement officers',
    accessLevel: 'Public (Anonymous Allowed)',
    parentRoute: '/',
    breadcrumb: ['Home (Opportunity Radar)', 'Trust & Verification Methodology'],
    entryPoints: ['Footer link', 'Detail Drawer verification badge info link'],
    outgoingLinks: ['/', '/report-issue', '/me/passport'],
    mainActions: ['Inspect Source Tier definitions', 'Navigate to Report an Issue'],
    informationHierarchy: {
      primaryVisible: [
        '4-Tier Source Classification Taxonomy',
        'Plain-Language Eligibility Label Definitions (`Eligible`, `Check one requirement`, `Potential match`, `Not eligible`)',
        'Strict Data Minimization & Zero Pay-to-Apply Policy',
      ],
      progressiveDisclosure: ['FAQ accordion on recurring program historical estimates'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Static constitutional document (never empty).',
      loadingState: 'Static server-rendered page.',
      errorOrUnavailableState: 'N/A.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'Indexable (Public Canonical)',
    seoAndSharingPolicy: 'Publicly indexable trust anchor page.',
    dataDependencies: ['Static trust constitution & source taxonomy'],
    analyticsEvents: ['trust_methodology_viewed'],
    accessibilityRequirements: ['Semantic headings (`h1`–`h3`) and high-contrast readable prose'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-report-issue',
    pageName: 'Report Incorrect, Broken, or Suspicious Opportunity',
    path: '/report-issue',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'discover' },
      implementationNote:
        'Implemented as an instant contextual modal (`reportingOpp`) triggered from the Flag icon on any Opportunity Card or Detail Drawer so the opportunity ID is automatically captured.',
    },
    sitemapGroup: 'Public & Trust Pages',
    pageTemplate: 'Contextual Detail Drawer / Canonical Share View',
    purpose:
      'Allow any student (anonymous or signed in) to flag a broken link, wrong deadline, eligibility mismatch, duplicate, or suspected scam in 2 clicks.',
    userNeedSolved: 'Protect fellow students when an employer form closes early or a listing looks questionable.',
    primaryTask: 'Select report reason (`Expired opportunity`, `Broken link`, `Wrong deadline`, `Suspicious organization`, etc.) and submit.',
    primaryUser: 'All Personas (A–F)',
    accessLevel: 'Public (Anonymous Allowed)',
    parentRoute: '/',
    breadcrumb: ['Home (Opportunity Radar)', 'Report Issue'],
    entryPoints: ['Flag icon on any Opportunity Card', 'Report Issue button in Detail Drawer'],
    outgoingLinks: ['/'],
    mainActions: ['Select structured Report Reason', 'Add optional verification details', 'Submit to Admin Queue'],
    informationHierarchy: {
      primaryVisible: [
        'Target Opportunity Title & Organization (Auto-bound)',
        '8 Structured Report Reasons',
        'Optional Details Input & Honest Review Notice',
      ],
      progressiveDisclosure: ['Toast confirmation upon submission'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'N/A.',
      loadingState: 'Instant modal open.',
      errorOrUnavailableState: 'Falls back to local queue if offline.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Interactive utility modal (`noindex`).',
    dataDependencies: ['Firestore `reports` collection (`allow create: if isValidIssueReport`)'],
    analyticsEvents: ['issue_report_submitted'],
    accessibilityRequirements: ['Accessible modal dialog with Escape key close'],
    unresolvedQuestions: [],
  },

  // ===========================================================================
  // GROUP 4: ADMINISTRATIVE CONSOLE (/admin/*)
  // ===========================================================================
  {
    id: 'rt-admin-console',
    pageName: 'Admin Source Verification, Moderation & Issue Queue',
    path: '/admin/verification-queue',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'admin' },
      implementationNote:
        'Live under `Strategy & Governance → Source Verification & Admin Governance` (`activeTab === "admin"`). Write operations (`moderateOpportunity`, `resolveIssueReport`) are enforced by Firestore Security Rules (`isAdmin()`).',
    },
    sitemapGroup: 'Administrative Console (/admin)',
    pageTemplate: 'Admin Verification Queue & Form',
    purpose:
      'Enable authorized staff to review community submissions, re-verify official links (`lastChecked`), expire closed listings, and resolve student issue reports.',
    userNeedSolved: 'Keep catalog accuracy, deadline freshness, and scam protection high without manual database edits.',
    primaryTask: 'Inspect `pending_review` listings and open student `reports`, verify official URLs, and publish/expire/resolve.',
    primaryUser: 'Platform Curator / Administrator (`isAdmin`)',
    accessLevel: 'Authenticated Admin (Firestore RBAC isAdmin)',
    parentRoute: null,
    breadcrumb: ['Admin Console', 'Source Verification & Governance'],
    entryPoints: ['Strategy & Governance → `Source Verification & Admin Governance`'],
    outgoingLinks: ['/', '/opportunities/[slug]'],
    mainActions: [
      'Publish `pending_review` opportunity after verifying official URL',
      'Click `Re-verify Today` to update `lastChecked` timestamp',
      'Click `Mark Expired` to remove closed listing from active public discovery',
      'Review Student Issue Reports and click `Mark Resolved`',
      'Submit / Publish new structured opportunity record',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Opportunity Verification & Lifecycle Registry Table (`published`, `pending_review`, `expired`)',
        'Source Classification & `Last Checked` Timestamp',
        'Student Issue Reports & Broken-Link Queue (`open` vs `resolved`)',
      ],
      progressiveDisclosure: ['New Opportunity Submission Modal'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Displays "Zero open student issue reports" when queue is clean.',
      loadingState: 'Real-time Firestore snapshot listener on `opportunities` and `reports`.',
      errorOrUnavailableState:
        'If a non-admin user views the console, write actions are clearly explained as restricted and enforced at the database layer by `firestore.rules` (`isAdmin()`).',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Strictly `noindex, nofollow`. Protected by Firestore security rules.',
    dataDependencies: ['Firestore `opportunities` (all statuses for admin)', 'Firestore `reports`'],
    analyticsEvents: ['admin_listing_reverified', 'admin_listing_expired', 'admin_report_resolved'],
    accessibilityRequirements: ['Semantic data tables with explicit column headers and action button labels'],
    unresolvedQuestions: [],
  },

  // ===========================================================================
  // GROUP 5: PARTNERS & INSTITUTIONS (/partners/* — DEFERRED ROADMAP)
  // ===========================================================================
  {
    id: 'rt-partners-institutions',
    pageName: 'College Placement Cell (TPO) & Institutional Partner Hub',
    path: '/partners/institutions',
    currentAppImplementation: {
      mechanism: 'Proposed Next.js Route (Mapped in IA Studio)',
      implementationNote:
        'Deliberately DEFERRED from MVP build per Section 6 guidelines. Documented in the Route Registry to define future B2B2C architecture without building unvalidated enterprise bloat.',
    },
    sitemapGroup: 'Partners & Institutions (/partners)',
    pageTemplate: 'Institutional Partner Portal',
    purpose:
      'Future Phase 2 workspace allowing Tier-2/Tier-3 College Training & Placement Officers (TPOs) to share verified batch-specific opportunity packs with students and track aggregate participation for NAAC/NIRF reporting.',
    userNeedSolved: 'Help under-resourced college placement cells distribute verified off-campus, government, and research fellowships to their batches.',
    primaryTask: 'Generate shareable batch eligibility packs and view aggregate cohort engagement.',
    primaryUser: 'College Training & Placement Officers (TPOs) & Academic Departments',
    accessLevel: 'Authenticated Institutional Partner (Deferred RBAC)',
    parentRoute: '/',
    breadcrumb: ['Home', 'Institutional Partners'],
    entryPoints: ['Future footer link `/partners/institutions`'],
    outgoingLinks: ['/', '/categories'],
    mainActions: [
      'Create Cohort Eligibility Pack (e.g., `2028 B.Tech ECE Verified Fellowships`)',
      'Submit official institutional research internship notice for verification',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Cohort Eligibility Pack Generator (Reuses Curated Collections & Passport Filters)',
        'Official Institutional Notice Submission Form (Reuses Submit Opportunity Modal)',
      ],
      progressiveDisclosure: ['Aggregate batch engagement summary (requires multi-tenant college org schema)'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'N/A (Deferred).',
      loadingState: 'N/A (Deferred).',
      errorOrUnavailableState: 'Explicitly marked Deferred until student WAU > 5,000.',
    },
    mvpStatus: 'Deferred (Post-MVP)',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy:
      'Public informational overview indexable when launched; authenticated TPO dashboard `noindex`. Never claim any college or agency is an official partner unless verified.',
    dataDependencies: ['Future `institutions` collection + `.ac.in` domain verification'],
    analyticsEvents: ['partner_cohort_pack_shared'],
    accessibilityRequirements: ['Standard WCAG AA institutional dashboard compliance'],
    unresolvedQuestions: [
      'Validate whether TPOs prefer a web dashboard or a ready-to-forward weekly WhatsApp/PDF notice circular.',
    ],
  },

  // ===========================================================================
  // GROUP 6: STRATEGY & GOVERNANCE STUDIOS (/internal/*)
  // ===========================================================================
  {
    id: 'rt-internal-ia-studio',
    pageName: 'Information Architecture, Sitemap & Route Registry Studio (Prompt 5)',
    path: '/internal/information-architecture',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'ia' },
      implementationNote:
        'Implemented Now in Prompt 5 (`components/InformationArchitectureStudio.tsx`) under `Strategy & Governance → Information Architecture & Sitemap Studio`.',
    },
    sitemapGroup: 'Strategy & Governance Studios (/internal)',
    pageTemplate: 'Internal Strategy & Governance Studio',
    purpose:
      'Interactive architectural blueprint governing MaukaLoop’s sitemap, route registry, desktop/mobile navigation separation, 7 critical page flows, SEO/expired-listing policy, and live readiness audit.',
    userNeedSolved: 'Ensure every public, user, admin, and future partner route is coherent, non-duplicative, and connected.',
    primaryTask: 'Audit routes, inspect page specifications, trace user flows, and jump directly to live views.',
    primaryUser: 'Product Architect, Engineering Team & Stakeholders',
    accessLevel: 'Internal Planning Studio (Non-Student Product Strategy)',
    parentRoute: null,
    breadcrumb: ['Strategy & Governance', 'Information Architecture & Sitemap Studio'],
    entryPoints: ['Top Nav `Strategy & Governance` → `Information Architecture & Sitemap Studio`'],
    outgoingLinks: [
      '/',
      '/internal/user-research',
      '/internal/competitive-intelligence',
      '/internal/brand-strategy',
      '/admin/verification-queue',
    ],
    mainActions: [
      'Explore Hierarchical Sitemap across all 6 route groups',
      'Filter & Audit Route Registry (detect collisions, missing specs, or broken links)',
      'Inspect Desktop, Mobile, and Internal Navigation separation',
      'Walk through the 7 Critical Page Flows and jump to live views',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Dynamic Coverage & Readiness Audit Bar (Calculated from live `ROUTE_REGISTRY`)',
        '7 Interactive IA Modules (Sitemap, Registry, Navigation, Flows, Page Specs, Audit, Roadmap)',
      ],
      progressiveDisclosure: ['Full Page Specification Inspector per selected route'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Filter reset action when search query matches 0 routes.',
      loadingState: 'Synchronous render from `/lib/route-registry.ts`.',
      errorOrUnavailableState: 'N/A.',
    },
    mvpStatus: 'Implemented Now (Prompt 5)',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Internal product strategy studio (`noindex`). Kept separate from student discovery links.',
    dataDependencies: ['`/lib/route-registry.ts`', '`/lib/navigation-architecture-data.ts`'],
    analyticsEvents: ['ia_studio_module_viewed'],
    accessibilityRequirements: ['Full keyboard navigation across all 7 studio modules'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-internal-user-research',
    pageName: 'User Personas, Stories & End-to-End Journey Studio (Prompt 4)',
    path: '/internal/user-research',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'research' },
      implementationNote:
        'Live in `components/UserResearchJourneyStudio.tsx` under `Strategy & Governance → User Research & Journey Studio`. Includes 1-click live persona simulation.',
    },
    sitemapGroup: 'Strategy & Governance Studios (/internal)',
    pageTemplate: 'Internal Strategy & Governance Studio',
    purpose:
      'Document and interactively test the 6 provisional personas (A–F), 8 Jobs-to-Be-Done, testable Given/When/Then user story backlog, 8 end-to-end journeys, and 18 edge cases.',
    userNeedSolved: 'Align product features with real student contexts and test the live feed through each persona.',
    primaryTask: 'Inspect personas/journeys and click "Simulate Persona in Live Opportunity Radar".',
    primaryUser: 'Product Manager, UX Researcher & Engineering Team',
    accessLevel: 'Internal Planning Studio (Non-Student Product Strategy)',
    parentRoute: '/internal/information-architecture',
    breadcrumb: ['Strategy & Governance', 'User Research & Journey Studio'],
    entryPoints: ['Strategy & Governance sub-navigation'],
    outgoingLinks: ['/', '/me/passport', '/internal/information-architecture'],
    mainActions: ['Inspect 6 Provisional Personas', 'Simulate Persona in Live Opportunity Radar', 'Filter Story Backlog'],
    informationHierarchy: {
      primaryVisible: ['Modules A–H (Personas, JTBD, Stories, Journeys, Onboarding, Story Map, Edge Cases, Validation)'],
      progressiveDisclosure: ['17-point persona inspector & stage-by-stage journey cards'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Filter reset option.',
      loadingState: 'Synchronous render.',
      errorOrUnavailableState: 'N/A.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Internal planning studio (`noindex`).',
    dataDependencies: ['`/lib/user-personas-data.ts`', '`/lib/user-stories-data.ts`', '`/lib/user-journeys-data.ts`'],
    analyticsEvents: ['persona_simulation_triggered'],
    accessibilityRequirements: ['Responsive stage cards without horizontal table overflow on mobile'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-internal-competitive',
    pageName: 'Competitive Intelligence & Product Differentiation Studio (Prompt 3)',
    path: '/internal/competitive-intelligence',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'competitive' },
      implementationNote:
        'Live in `components/CompetitiveIntelligenceStudio.tsx` under `Strategy & Governance → Competitive Intelligence & Differentiation Studio`.',
    },
    sitemapGroup: 'Strategy & Governance Studios (/internal)',
    pageTemplate: 'Internal Strategy & Governance Studio',
    purpose:
      'Evidence-backed teardown across 8 competitor groups (A–H), 32-feature × 12-competitor comparison matrix, 8 market gaps, and niche wedge strategy.',
    userNeedSolved: 'Ensure MaukaLoop builds defensible differentiation rather than copying generic job boards.',
    primaryTask: 'Inspect competitor profiles, 32-feature matrix cells, and 2nd-Year B.Tech signature demo.',
    primaryUser: 'Product Strategy & Engineering Team',
    accessLevel: 'Internal Planning Studio (Non-Student Product Strategy)',
    parentRoute: '/internal/information-architecture',
    breadcrumb: ['Strategy & Governance', 'Competitive Intelligence Studio'],
    entryPoints: ['Strategy & Governance sub-navigation'],
    outgoingLinks: ['/', '/internal/information-architecture'],
    mainActions: ['Inspect 384 Matrix Cells with Evidence Badges', 'Trigger 2nd-Year B.Tech Signature Journey'],
    informationHierarchy: {
      primaryVisible: ['Modules A–I (Landscape, Profiles, 32-Feature Matrix, Gaps, Strategy, Roadmap, Experiments, Sources, Quality)'],
      progressiveDisclosure: ['Cell Evidence Inspector'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Filter reset.',
      loadingState: 'Synchronous render.',
      errorOrUnavailableState: 'N/A.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Internal strategy studio (`noindex`).',
    dataDependencies: ['`/lib/competitive-intelligence-data.ts`', '`/lib/product-differentiation-data.ts`'],
    analyticsEvents: ['matrix_cell_inspected'],
    accessibilityRequirements: ['Sticky first column in matrix with keyboard-accessible cell selection'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-internal-brand',
    pageName: 'Brand Naming, Identity & Positioning Studio (Prompt 2)',
    path: '/internal/brand-strategy',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'brand' },
      implementationNote:
        'Live in `components/BrandStrategyStudio.tsx` under `Strategy & Governance → Brand Naming, Identity & Positioning Studio`.',
    },
    sitemapGroup: 'Strategy & Governance Studios (/internal)',
    pageTemplate: 'Internal Strategy & Governance Studio',
    purpose:
      'Govern the MaukaLoop brand architecture, 15 evaluated name candidates, "The Opportunity Signal" SVG mark, typography, and plain-language microcopy rules.',
    userNeedSolved: 'Maintain a calm, trustworthy, high-signal visual and verbal identity across the platform.',
    primaryTask: 'Preview brand candidates, inspect logo variants, and audit UI copy guardrails.',
    primaryUser: 'Brand, Design & Product Team',
    accessLevel: 'Internal Planning Studio (Non-Student Product Strategy)',
    parentRoute: '/internal/information-architecture',
    breadcrumb: ['Strategy & Governance', 'Brand Strategy Studio'],
    entryPoints: ['Strategy & Governance sub-navigation'],
    outgoingLinks: ['/', '/internal/information-architecture'],
    mainActions: ['Test Brand Name Candidate in Live App Header', 'Inspect 6 SVG Logo Variants'],
    informationHierarchy: {
      primaryVisible: ['Brand Scorecard, Visual Identity Tokens, Voice & Microcopy System'],
      progressiveDisclosure: ['Candidate scoring rationale'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'N/A.',
      loadingState: 'Synchronous render.',
      errorOrUnavailableState: 'N/A.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Internal design system studio (`noindex`).',
    dataDependencies: ['`/lib/brand-strategy-data.ts`'],
    analyticsEvents: ['brand_candidate_previewed'],
    accessibilityRequirements: ['WCAG AA contrast token verification displayed inline'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-internal-design-system',
    pageName: 'Design System, Tokens, Accessibility & Shared Component Studio (Prompt 6)',
    path: '/internal/design-system',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'design' },
      implementationNote:
        'Live in `components/DesignSystemStudio.tsx` under `Strategy & Governance → Design System & UI Guidelines Studio`. Renders actual shared components from `components/ui/design-system.tsx`.',
    },
    sitemapGroup: 'Strategy & Governance Studios (/internal)',
    pageTemplate: 'Internal Strategy & Governance Studio',
    purpose:
      'Interactive governance studio for semantic CSS custom properties, real-time WCAG 2.2 luminance contrast calculations, typography scale, shared UI primitives, responsive breakpoint containers (320px–1440px), and reduced-motion standards.',
    userNeedSolved: 'Verify that every token, shared component, contrast ratio, and accessibility guardrail matches production behavior.',
    primaryTask: 'Inspect tokens, test WCAG contrast pairs, interact with shared UI components, and preview responsive widths.',
    primaryUser: 'Design Systems Architect, Accessibility Specialist & Frontend Engineering Team',
    accessLevel: 'Internal Planning Studio (Non-Student Product Strategy)',
    parentRoute: '/internal/information-architecture',
    breadcrumb: ['Strategy & Governance', 'Design System & UI Guidelines Studio'],
    entryPoints: ['Strategy & Governance sub-navigation'],
    outgoingLinks: ['/', '/internal/information-architecture', '/internal/brand-strategy'],
    mainActions: [
      'Run live WCAG 2.2 contrast calculations across semantic tokens',
      'Test shared Button, OpportunityCard, EligibilityIndicator, FormField, and AccessibleModal states',
      'Preview OpportunityCard across 320px, 375px, 430px, 768px, 1024px, and 1440px widths',
      'Toggle prefers-reduced-motion simulation',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Dynamic Token & Component Audit Bar',
        'Modules A–H (Color & Contrast, Typography, Spacing, Component Gallery, Responsive Preview, Motion, Accessibility, Codebase Audit)',
      ],
      progressiveDisclosure: ['Interactive AccessibleModal dialog verification'],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Category filter reset.',
      loadingState: 'Synchronous render + toggleable Skeleton preview.',
      errorOrUnavailableState: 'Interactive form validation error state preview.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Internal design system studio (`noindex`).',
    dataDependencies: ['`/lib/design-tokens.ts`', '`/lib/design-system-data.ts`', '`/components/ui/design-system.tsx`'],
    analyticsEvents: ['design_system_module_inspected'],
    accessibilityRequirements: ['Full WCAG 2.2 AA contrast & keyboard dialog verification'],
    unresolvedQuestions: [],
  },
  {
    id: 'rt-internal-ingestion-governance',
    pageName: 'Ingestion Pipeline, Source Provenance & Verification Workflow Studio (Prompt 7)',
    path: '/internal/ingestion-governance',
    currentAppImplementation: {
      mechanism: 'Active SPA Tab / Lens / Drawer in OpportunityRadarApp',
      liveViewTarget: { tab: 'ingestion' },
      implementationNote:
        'Live in `components/IngestionGovernanceStudio.tsx` under `Strategy & Governance → Ingestion & Verification Pipeline Studio`. Connected to `/api/ingestion/check`, shared Opportunity Radar state, and Firestore moderation.',
    },
    sitemapGroup: 'Strategy & Governance Studios (/internal)',
    pageTemplate: 'Internal Strategy & Governance Studio',
    purpose:
      'Operate the 8-stage ingestion pipeline (Source Registry → Fetch/Discover → Extract → Normalize → Validate → Deduplicate → Verification Queue → Publish/Monitor), 10 governance modules (A–J), and repeatable 12-step Controlled Demonstration Workflow.',
    userNeedSolved:
      'Ensure every opportunity in MaukaLoop has traceable source provenance, strict deadline evidence discipline, explainable duplicate resolution, and audited verification.',
    primaryTask:
      'Register and probe sources, inspect raw vs normalized extractions, resolve duplicates and source diffs, verify queue items, and run the 12-step synthetic demo.',
    primaryUser: 'Data Platform Architect, Trust & Safety Engineer & Administrator (`isAdmin`)',
    accessLevel: 'Internal Planning Studio (Non-Student Product Strategy)',
    parentRoute: '/internal/information-architecture',
    breadcrumb: ['Strategy & Governance', 'Ingestion & Verification Pipeline Studio'],
    entryPoints: ['Strategy & Governance sub-navigation', 'Admin Console verification link'],
    outgoingLinks: ['/', '/admin/verification-queue', '/internal/information-architecture'],
    mainActions: [
      'Execute 12-Step Controlled Demonstration Workflow (C-DAC & BARC fixtures)',
      'Register, pause, or run server HTTP / fixture probes on registered sources',
      'Inspect side-by-side raw evidence snippets vs normalized candidate fields',
      'Resolve duplicate candidates while preserving verified official fields',
      'Approve or reject Critical/Important source-change diffs',
      'Verify and publish records from the unified Verification Queue to Opportunity Radar',
    ],
    informationHierarchy: {
      primaryVisible: [
        'Authorization, Server Scheduling & Non-Endorsement Boundary Bar',
        '12-Step Controlled Demonstration Runner',
        'Modules A–J (Pipeline Overview, Source Registry, Runs, Extraction, Duplicates, Changes, Verification Queue, Source Health, Audit Log, Sandbox)',
      ],
      progressiveDisclosure: [
        'Register New Source Modal',
        'Edit Normalized Candidate Fields with Mandatory Citation Modal',
      ],
    },
    emptyLoadingErrorStates: {
      emptyState: 'Actionable empty state when duplicate or diff queues are cleared.',
      loadingState: 'Button loading spinner during `/api/ingestion/check` server probe.',
      errorOrUnavailableState:
        'Applies consecutive-failure backoff and preserves existing published listings with a non-alarming freshness warning.',
    },
    mvpStatus: 'Existing & Verified in App',
    seoIndexability: 'NoIndex (Private Workspace / Admin / Internal Studio)',
    seoAndSharingPolicy: 'Internal data governance studio (`noindex`).',
    dataDependencies: [
      '`/lib/ingestion/ingestion-types.ts`',
      '`/lib/ingestion/normalization.ts`',
      '`/lib/ingestion/deduplication.ts`',
      '`/lib/ingestion/change-detection.ts`',
      '`/lib/ingestion/ingestion-service.ts`',
      '`/app/api/ingestion/check/route.ts`',
    ],
    analyticsEvents: ['ingestion_run_executed', 'demo_workflow_step_completed', 'queue_item_verified'],
    accessibilityRequirements: ['Full keyboard navigation, semantic data tables, and accessible modals'],
    unresolvedQuestions: [],
  },
];

export interface RouteRegistryAuditReport {
  totalRoutes: number;
  existingAndVerifiedCount: number;
  implementedNowCount: number;
  prototypeOnlyCount: number;
  deferredCount: number;
  publicIndexableCount: number;
  conditionalIndexCount: number;
  noIndexCount: number;
  publicAnonymousCount: number;
  progressiveWorkspaceCount: number;
  adminAuthorizedCount: number;
  partnerDeferredCount: number;
  internalStudioCount: number;
  missingPageSpecsCount: number;
  duplicatePathCollisions: string[];
  brokenParentReferences: { routeId: string; missingParent: string }[];
  brokenOutgoingReferences: { routeId: string; missingTarget: string }[];
}

/**
 * Dynamically calculates coverage, readiness, and referential integrity across ROUTE_REGISTRY.
 * Zero hardcoded numbers.
 */
export function computeRouteRegistryAudit(
  routes: RouteRegistryEntry[] = ROUTE_REGISTRY
): RouteRegistryAuditReport {
  const pathSet = new Set<string>();
  const duplicatePathCollisions: string[] = [];

  for (const r of routes) {
    if (pathSet.has(r.path)) {
      duplicatePathCollisions.push(r.path);
    }
    pathSet.add(r.path);
  }

  const brokenParentReferences: { routeId: string; missingParent: string }[] = [];
  const brokenOutgoingReferences: { routeId: string; missingTarget: string }[] = [];
  let missingPageSpecsCount = 0;

  for (const r of routes) {
    if (
      !r.purpose.trim() ||
      !r.userNeedSolved.trim() ||
      !r.primaryTask.trim() ||
      r.mainActions.length === 0 ||
      r.informationHierarchy.primaryVisible.length === 0
    ) {
      missingPageSpecsCount += 1;
    }

    if (r.parentRoute && !pathSet.has(r.parentRoute)) {
      brokenParentReferences.push({ routeId: r.id, missingParent: r.parentRoute });
    }

    for (const target of r.outgoingLinks) {
      if (!pathSet.has(target)) {
        brokenOutgoingReferences.push({ routeId: r.id, missingTarget: target });
      }
    }
  }

  return {
    totalRoutes: routes.length,
    existingAndVerifiedCount: routes.filter(
      (r) => r.mvpStatus === 'Existing & Verified in App'
    ).length,
    implementedNowCount: routes.filter((r) => r.mvpStatus === 'Implemented Now (Prompt 5)').length,
    prototypeOnlyCount: routes.filter((r) => r.mvpStatus === 'Interactive Prototype Only').length,
    deferredCount: routes.filter((r) => r.mvpStatus === 'Deferred (Post-MVP)').length,
    publicIndexableCount: routes.filter(
      (r) => r.seoIndexability === 'Indexable (Public Canonical)'
    ).length,
    conditionalIndexCount: routes.filter(
      (r) => r.seoIndexability === 'Conditional Index (NoIndex on Expire / 410 on Fraud)'
    ).length,
    noIndexCount: routes.filter(
      (r) => r.seoIndexability === 'NoIndex (Private Workspace / Admin / Internal Studio)'
    ).length,
    publicAnonymousCount: routes.filter(
      (r) => r.accessLevel === 'Public (Anonymous Allowed)'
    ).length,
    progressiveWorkspaceCount: routes.filter(
      (r) =>
        r.accessLevel === 'Progressive Workspace (Local-First + Optional Google Auth Sync)'
    ).length,
    adminAuthorizedCount: routes.filter(
      (r) => r.accessLevel === 'Authenticated Admin (Firestore RBAC isAdmin)'
    ).length,
    partnerDeferredCount: routes.filter(
      (r) => r.accessLevel === 'Authenticated Institutional Partner (Deferred RBAC)'
    ).length,
    internalStudioCount: routes.filter(
      (r) => r.accessLevel === 'Internal Planning Studio (Non-Student Product Strategy)'
    ).length,
    missingPageSpecsCount,
    duplicatePathCollisions,
    brokenParentReferences,
    brokenOutgoingReferences,
  };
}
