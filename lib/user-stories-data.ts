import { PersonaCode } from '@/lib/user-personas-data';

export type CapabilityAreaCode =
  | 'A'
  | 'B'
  | 'C'
  | 'D'
  | 'E'
  | 'F'
  | 'G'
  | 'H'
  | 'I';

export type StoryPriority = 'P0' | 'P1' | 'P2' | 'P3';

export type ImplementationRealityStatus =
  | 'Live in MVP (Working Frontend + Firestore / Local State)'
  | 'Interactive Prototype (Local State / Simulated Trigger)'
  | 'Requires External Backend Worker / Integration (Deferred)';

export interface UserStoryItem {
  id: string;
  capabilityCode: CapabilityAreaCode;
  capabilityName: string;
  personaCode: PersonaCode | 'ALL' | 'ADMIN';
  personaName: string;
  userStory: string;
  priority: StoryPriority;
  neededForMvp: boolean;
  implementationStatus: ImplementationRealityStatus;
  preconditions: string;
  acceptanceCriteria: string[]; // Given/When/Then testable statements
  edgeCases: string[];
  dependencies: string[];
  successMetric: string;
}

export interface StoryMapActivity {
  activityNumber: number;
  activityTitle: string;
  userQuestionAnswered: string;
  backboneTasks: string[];
  mvpSliceStories: string[];
  nextReleaseStories: string[];
  laterEnhancements: string[];
  deferredItems: string[];
  technicalRealityNote: string;
}

export const CAPABILITY_AREAS: { code: CapabilityAreaCode; name: string; summary: string }[] = [
  {
    code: 'A',
    name: 'Anonymous Discovery',
    summary: 'Browse, search, filter by batch/year/category, and open official links without mandatory signup walls.',
  },
  {
    code: 'B',
    name: 'Opportunity Passport',
    summary: 'Progressive profile setup for academic stage, degree, branch, batch, skills, and exam qualifications.',
  },
  {
    code: 'C',
    name: 'Eligibility Intelligence',
    summary: 'Rule-by-rule plain-language eligibility breakdown with honest ambiguity handling.',
  },
  {
    code: 'D',
    name: 'Alerts & Deadline Management',
    summary: 'Save listings, follow recurring programs, configure digests, and distinguish historical vs. official dates.',
  },
  {
    code: 'E',
    name: 'Application Tracking',
    summary: 'Manual cross-portal pipeline tracking (Saved → Preparing → Applied → Outcome) and .ics calendar export.',
  },
  {
    code: 'F',
    name: 'Trust & Reporting',
    summary: 'Official source provenance, last-checked timestamps, and 1-click user reporting for broken/suspicious links.',
  },
  {
    code: 'G',
    name: 'Preparation & Career Development',
    summary: 'Preparation checklists, required documents (NOC/LoR/SOP), and beginner-friendly pathways without course upsells.',
  },
  {
    code: 'H',
    name: 'Administration & Data Quality',
    summary: 'Source ingestion, Gemini AI circular field extraction, duplicate checks, and moderation queue.',
  },
  {
    code: 'I',
    name: 'Working-Professional Experience',
    summary: 'Experience-bracket filtering and student-only noise suppression for 1–3 year professionals.',
  },
];

export const USER_STORY_BACKLOG: UserStoryItem[] = [
  // A. ANONYMOUS DISCOVERY
  {
    id: 'US-A01',
    capabilityCode: 'A',
    capabilityName: 'Anonymous Discovery',
    personaCode: 'A',
    personaName: 'First-Year Explorer (All Anonymous Visitors)',
    userStory:
      'As an anonymous student visitor, I want to browse, search, and filter opportunities and open official application links without creating an account, so that I can verify MaukaLoop’s value in under 60 seconds.',
    priority: 'P0',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'User lands on MaukaLoop without an active Firebase Auth session.',
    acceptanceCriteria: [
      'GIVEN an unauthenticated visitor lands on the homepage, WHEN they scroll the Opportunity Radar feed or use keyword search, THEN all published active opportunities render without any blocking login modal.',
      'GIVEN an unauthenticated visitor clicks "Official Source" on any card or detail drawer, WHEN the link opens, THEN they are routed directly to the canonical external URL without a signup gate.',
    ],
    edgeCases: [
      'Expired opportunities must automatically be excluded from the default public feed.',
      'If the user saves an item while signed out, store it in local state and clearly inform them that signing in is required to sync across devices.',
    ],
    dependencies: ['Public read rule on Firestore `opportunities` collection (`status == "published"`).'],
    successMetric: '>= 70% of anonymous visitors interact with a filter, card, or official link before bouncing.',
  },
  {
    id: 'US-A02',
    capabilityCode: 'A',
    capabilityName: 'Anonymous Discovery',
    personaCode: 'C',
    personaName: 'Final-Year Placement Seeker',
    userStory:
      'As a final-year student, I want to filter opportunities simultaneously by Opportunity Category, Academic Stage, Graduation Batch (e.g., 2027), and Work Mode, so that I only inspect drives open to my cohort.',
    priority: 'P0',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'Published opportunities contain structured `eligibleStages`, `eligibleBatches`, and `category` arrays.',
    acceptanceCriteria: [
      'GIVEN the user selects "Final Year" and Batch "2027", WHEN the feed updates, THEN only opportunities whose `eligibleStages` include "Final Year" and `eligibleBatches` include `2027` are displayed.',
      'GIVEN each opportunity card is rendered, WHEN the user scans the card, THEN the category label (e.g., "Internships", "Virtual Job Simulations", "Training & Certifications") is explicitly shown so a simulation or course is never mistaken for a job.',
    ],
    edgeCases: [
      'When 0 opportunities match the active filter combination, display a helpful empty state with a 1-click "Reset Filters" action and show how many opportunities exist if the batch/work-mode constraint is relaxed.',
    ],
    dependencies: ['Normalized opportunity schema in `/lib/opportunities-data.ts`.'],
    successMetric: 'Median time to narrow feed to cohort-relevant listings < 15 seconds.',
  },

  // B. OPPORTUNITY PASSPORT
  {
    id: 'US-B01',
    capabilityCode: 'B',
    capabilityName: 'Opportunity Passport',
    personaCode: 'B',
    personaName: 'Second-Year Opportunity Builder',
    userStory:
      'As a student, I want to set my Academic Stage and Graduation Batch in 2 clicks right from the hero section before filling out a long profile, so that I see immediate personalized eligibility results.',
    priority: 'P0',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'Hero Opportunity Passport widget is visible on the main Opportunity Radar view.',
    acceptanceCriteria: [
      'GIVEN a user changes "Academic Stage" (e.g., to "Second Year") or "Graduation Batch" (e.g., to "2028") in the hero Passport box, WHEN the selection changes, THEN the live counts of Eligible and Potential matches and every card’s eligibility status recalculate immediately.',
      'GIVEN the user has not entered optional fields (like institution name or quiet hours), WHEN eligibility is evaluated, THEN the system still evaluates stage, batch, degree, and experience without forcing form completion.',
    ],
    edgeCases: [
      'Never ask for phone number, Aadhaar/ID, caste, family income, or exact date of birth during onboarding.',
    ],
    dependencies: ['`evaluateEligibility` deterministic rule engine.'],
    successMetric: '>= 55% of first-time sessions adjust or apply a Passport stage/batch preset.',
  },
  {
    id: 'US-B02',
    capabilityCode: 'B',
    capabilityName: 'Opportunity Passport',
    personaCode: 'ALL',
    personaName: 'All Personas',
    userStory:
      'As a returning user, I want to edit or remove my degree, branch, skills, and qualified examinations in my Opportunity Passport—and understand how each field changes my recommendations—so that I stay in control of my profile data.',
    priority: 'P1',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'User navigates to the Opportunity Passport tab.',
    acceptanceCriteria: [
      'GIVEN the user adds or deletes a skill or qualified examination (e.g., GATE, TCS NQT), WHEN saved, THEN the updated profile persists to `localStorage` immediately and to Firestore `users/{uid}` if authenticated.',
      'GIVEN the user updates their graduation year or degree, WHEN they return to Opportunity Radar, THEN previously saved tracker items remain intact while their eligibility status badge updates to reflect the new profile.',
    ],
    edgeCases: [
      'Skill tags must be capped at 20 items and sanitized to prevent oversized document payloads.',
    ],
    dependencies: ['`FirebaseProvider` profile sync and Firestore `users/{uid}` security rules.'],
    successMetric: 'Zero profile save errors; 100% reflection of changes in eligibility badges.',
  },

  // C. ELIGIBILITY INTELLIGENCE
  {
    id: 'US-C01',
    capabilityCode: 'C',
    capabilityName: 'Eligibility Intelligence',
    personaCode: 'B',
    personaName: 'Second-Year Opportunity Builder',
    userStory:
      'As a student evaluating an opportunity, I want to see a plain-language breakdown of which requirements I meet, which I do not meet, and which require manual confirmation on the official notice, so that I never rely on a black-box match score.',
    priority: 'P0',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'User opens the detail drawer or inspects an opportunity card.',
    acceptanceCriteria: [
      'GIVEN an opportunity is evaluated against the user’s Opportunity Passport, WHEN all structured criteria (stage, degree, batch, experience, exam, skills) pass, THEN display "Eligible based on your profile" and list every passed rule.',
      'GIVEN structured criteria pass except 1–2 items that require user verification (e.g., partial skill overlap or unverified paper code), WHEN rendered, THEN display "Check one requirement" or "Potential match" and explicitly list what the user must verify on the official page.',
      'GIVEN a hard criterion fails (e.g., user is First Year but listing requires Final Year), WHEN rendered, THEN display "Not eligible based on the listed criteria" and state the exact disqualifying rule.',
    ],
    edgeCases: [
      'System must NEVER state "You are 100% guaranteed eligible" because official circulars may contain additional institutional, citizenship, or departmental clauses.',
    ],
    dependencies: ['`evaluateEligibility` function in `/lib/opportunities-data.ts`.'],
    successMetric: '< 3% user-reported false-positive eligibility mismatches.',
  },

  // D. ALERTS & DEADLINE MANAGEMENT
  {
    id: 'US-D01',
    capabilityCode: 'D',
    capabilityName: 'Alerts & Deadline Management',
    personaCode: 'B',
    personaName: 'Second-Year Opportunity Builder',
    userStory:
      'As a student planning my semester, I want to follow recurring annual programs (such as GSoC, Google STEP, or IASc Summer Research Fellowship) and clearly see whether dates are officially announced or estimated from historical cycles, so that I can start preparing before applications open.',
    priority: 'P1',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'Recurring programs registry is loaded with historical window metadata.',
    acceptanceCriteria: [
      'GIVEN a recurring program whose next cycle is not yet officially announced, WHEN displayed in the Recurring Program Radar, THEN it must be labeled "Estimated from historical cycle" and never present a predicted opening month as a confirmed official deadline.',
      'GIVEN the user clicks "Follow Cycle", WHEN toggled, THEN the program ID is saved to `profile.followedPrograms` and displays the recommended preparation checklist.',
    ],
    edgeCases: [
      'If a program skips a year or changes eligibility rules, the UI must remind users to verify the official announcement once published.',
    ],
    dependencies: ['`RECURRING_PROGRAMS` dataset and `followedPrograms` profile array.'],
    successMetric: '>= 20% of 1st and 2nd-year users follow at least 1 recurring program.',
  },
  {
    id: 'US-D02',
    capabilityCode: 'D',
    capabilityName: 'Alerts & Deadline Management',
    personaCode: 'ALL',
    personaName: 'All Personas',
    userStory:
      'As a user, I want to configure my alert digest frequency (Daily, Weekly, Closing-Soon Only, or Paused) and quiet hours, so that I receive timely deadline reminders without notification spam.',
    priority: 'P1',
    neededForMvp: true,
    implementationStatus: 'Interactive Prototype (Local State / Simulated Trigger)',
    preconditions: 'User accesses Mauka Alerts & Digest Controls in the Tracker tab.',
    acceptanceCriteria: [
      'GIVEN the user selects "Closing-Soon Reminders Only" or "Paused", WHEN changed, THEN the preference is saved in their profile state.',
      'GIVEN email/WhatsApp outbound delivery requires an external messaging gateway, WHEN the user configures alert settings in the MVP, THEN the UI persists their preference and honestly notes that live external push/email dispatch requires backend gateway configuration.',
    ],
    edgeCases: [
      'Users must be able to pause all notifications in a single click.',
    ],
    dependencies: ['Profile state (`digestFrequency`, `quietHours`) + future email/push worker.'],
    successMetric: '< 5% notification opt-out/pause rate among active weekly users once gateway is live.',
  },

  // E. APPLICATION TRACKING
  {
    id: 'US-E01',
    capabilityCode: 'E',
    capabilityName: 'Application Tracking',
    personaCode: 'C',
    personaName: 'Final-Year Placement Seeker & Recent Graduate',
    userStory:
      'As an applicant applying on external company and government websites, I want to manually move saved opportunities through stages (Saved, Preparing, Applied, Assessment, Interview, Offer, Rejected, Withdrawn), record personal notes, and export deadlines to my calendar (.ics), so that I can manage all my applications in one place.',
    priority: 'P0',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'User saves one or more opportunities from the Radar feed.',
    acceptanceCriteria: [
      'GIVEN a user clicks "Save" on an opportunity card, WHEN saved, THEN it appears in the Tracker tab under the "Saved" stage with its deadline countdown.',
      'GIVEN a user changes the stage dropdown to "Applied" or "Assessment" and types preparation notes, WHEN updated, THEN the change persists in local storage (or Firestore `applications` when signed in).',
      'GIVEN the user clicks "Export .ics Calendar", WHEN triggered, THEN a valid `.ics` calendar file containing all tracked deadlines and official URLs downloads to their device.',
    ],
    edgeCases: [
      'The interface must explicitly state that application stages are user-managed and NEVER imply that MaukaLoop automatically reads external employer ATS status or guarantees interview updates.',
    ],
    dependencies: ['Firestore `applications` collection and `.ics` generator in `OpportunityRadarApp.tsx`.'],
    successMetric: '>= 25% of engaged users track >= 3 opportunities in the Tracker.',
  },

  // F. TRUST & REPORTING
  {
    id: 'US-F01',
    capabilityCode: 'F',
    capabilityName: 'Trust & Reporting',
    personaCode: 'ALL',
    personaName: 'All Personas',
    userStory:
      'As a student, I want to see the source classification, last-checked date, and official domain on every opportunity—and report a broken link, wrong deadline, eligibility mismatch, or suspected fee/scam in 2 clicks—so that bad listings are quickly reviewed and corrected.',
    priority: 'P0',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'User views any opportunity card or detail drawer.',
    acceptanceCriteria: [
      'GIVEN any opportunity card or detail view, WHEN rendered, THEN it displays `sourceType` (`Official source`, `Verified partner`, or `Aggregated source`), `lastChecked` date, and `deadlineType`.',
      'GIVEN a user clicks "Report Issue" on a listing, WHEN they select a reason (`Broken link`, `Wrong deadline`, `Suspicious / Scam`, `Eligibility mismatch`, `Expired early`) and submit, THEN a report record is created and a confirmation banner is shown.',
    ],
    edgeCases: [
      'Never use a generic "100% Verified Safe" badge to imply every external employer action is guaranteed; clearly state what was verified (source URL and notice text as of `lastChecked`).',
    ],
    dependencies: ['Firestore `reports` collection and Admin Moderation queue.'],
    successMetric: '100% of user reports visible in Admin Governance console within 1 second.',
  },

  // G. PREPARATION & CAREER DEVELOPMENT
  {
    id: 'US-G01',
    capabilityCode: 'G',
    capabilityName: 'Preparation & Career Development',
    personaCode: 'A',
    personaName: 'First-Year Explorer & Second-Year Builder',
    userStory:
      'As a student preparing to apply, I want to see the required skills, maximum experience rules, and preparation steps for an opportunity—and switch to beginner-friendly lenses when an opportunity is too advanced—without being pushed into buying paid courses.',
    priority: 'P1',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'User inspects an opportunity detail drawer or Recurring Program card.',
    acceptanceCriteria: [
      'GIVEN a user opens an opportunity drawer, WHEN they view the eligibility & preparation section, THEN required skills and missing skills from their Passport are clearly highlighted.',
      'GIVEN a user is not yet eligible for an advanced opportunity, WHEN they click the "First-Year Friendly" or "Zero-Experience" radar lens, THEN they are shown legitimate beginner programs and free virtual simulations with zero paid EdTech upsells.',
    ],
    edgeCases: [
      'Any listed training or simulation must carry a distinct category label so the user knows it is educational preparation, not paid employment.',
    ],
    dependencies: ['Radar lenses (`first_year`, `no_experience`, `recurring`) and skill diff check.'],
    successMetric: 'Zero paid-course upsell prompts in student discovery flows.',
  },

  // H. ADMINISTRATION & DATA QUALITY
  {
    id: 'US-H01',
    capabilityCode: 'H',
    capabilityName: 'Administration & Data Quality',
    personaCode: 'ADMIN',
    personaName: 'Platform Curator / Administrator',
    userStory:
      'As an administrator, I want to submit or review opportunities, inspect source classification and last-checked timestamps, publish or expire listings, and resolve student issue reports, so that catalog accuracy stays high.',
    priority: 'P0',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'User navigates to Strategy & Governance → Source Verification & Admin Governance.',
    acceptanceCriteria: [
      'GIVEN an authenticated administrator views the Verification Registry, WHEN they click "Re-verify Today", "Publish", or "Mark Expired", THEN the opportunity’s `lastChecked` date or `status` updates in Firestore.',
      'GIVEN student issue reports exist in the queue, WHEN the admin reviews a report and clicks "Mark Resolved", THEN the report status changes to `resolved`.',
    ],
    edgeCases: [
      'Non-admin users who submit a community opportunity have their listing placed in `pending_review` status rather than `published` until an admin approves it.',
    ],
    dependencies: ['Firestore RBAC rules (`isAdmin()`) on `opportunities` and `reports`.'],
    successMetric: 'Median time to review and publish or expire a flagged listing < 60 seconds.',
  },

  // I. WORKING-PROFESSIONAL EXPERIENCE
  {
    id: 'US-I01',
    capabilityCode: 'I',
    capabilityName: 'Working-Professional Experience',
    personaCode: 'F',
    personaName: 'Early-Career Working Professional (1–3 Yrs)',
    userStory:
      'As an early-career working professional (1–3 years experience), I want to set my stage to "Early Professional (1-3 yrs)" and experience in months so that undergraduate-only internships are filtered out of my Recommended feed.',
    priority: 'P2',
    neededForMvp: true,
    implementationStatus: 'Live in MVP (Working Frontend + Firestore / Local State)',
    preconditions: 'User selects `Early Professional (1-3 yrs)` in Opportunity Passport.',
    acceptanceCriteria: [
      'GIVEN a user sets `academicStage` to `Early Professional (1-3 yrs)` and `experienceMonths` to `20`, WHEN they activate the "Recommended" lens, THEN any opportunity restricted solely to `First Year`, `Second Year`, or `Third Year` undergraduates is excluded.',
      'GIVEN fellowships, open-source cohorts, or roles that accept `Early Professional (1-3 yrs)` exist, WHEN filtered, THEN they surface with accurate eligibility explanations.',
    ],
    edgeCases: [
      'If very few professional opportunities are currently indexed in the student-first MVP catalog, display a transparent notice rather than padding the feed with undergraduate-only listings.',
    ],
    dependencies: ['`AcademicStage` enum and `evaluateEligibility` stage/experience check.'],
    successMetric: '0 undergraduate-only listings shown as "Eligible" when profile is set to `Early Professional (1-3 yrs)`.',
  },
];

export const USER_STORY_MAP: StoryMapActivity[] = [
  {
    activityNumber: 1,
    activityTitle: '1. Discover MaukaLoop & Understand Value',
    userQuestionAnswered: 'What is this platform and can I see real opportunities right now without a signup wall?',
    backboneTasks: ['Land on homepage', 'Understand value proposition in <15s', 'Scan live opportunity count'],
    mvpSliceStories: ['US-A01: Zero-wall anonymous feed & search', 'Clear tagline & stage-specific promise'],
    nextReleaseStories: ['Shareable cohort-specific landing links (e.g., `/batch/2028-cse`)'],
    laterEnhancements: ['Regional language summaries for state government scholarships'],
    deferredItems: ['Marketing blog / CMS content hub'],
    technicalRealityNote: 'LIVE IN MVP: Full anonymous discovery works immediately without login.',
  },
  {
    activityNumber: 2,
    activityTitle: '2. Explore & Filter Opportunities',
    userQuestionAnswered: 'What opportunities can I pursue now across jobs, internships, fellowships, and govt schemes?',
    backboneTasks: ['Filter by category', 'Filter by stage & batch', 'Switch radar lenses (Closing Soon, First-Year, Zero-Exp)'],
    mvpSliceStories: ['US-A02: Multi-facet filtering & explicit category labels', 'Curated Collections view'],
    nextReleaseStories: ['Saved custom search filter presets'],
    laterEnhancements: ['Stipend/CTC numeric slider filter'],
    deferredItems: ['Boolean query builder for recruiters'],
    technicalRealityNote: 'LIVE IN MVP: Instant client-side filtering over Firestore/seeded records.',
  },
  {
    activityNumber: 3,
    activityTitle: '3. Configure Opportunity Passport & Understand Eligibility',
    userQuestionAnswered: 'Why am I a match—or what one requirement do I need to check before applying?',
    backboneTasks: ['Set stage & batch in 2 clicks', 'Add degree, branch, skills & exams', 'Inspect rule-by-rule drawer'],
    mvpSliceStories: ['US-B01: 2-click hero Passport', 'US-B02: Full Passport editor', 'US-C01: Plain-English rule breakdown'],
    nextReleaseStories: ['Branch synonym normalization (e.g., CSE / IT / Computer Engineering)'],
    laterEnhancements: ['Optional resume text skill-tag extractor (privacy-preserving client-side)'],
    deferredItems: ['Mandatory DigiLocker / college ID document upload'],
    technicalRealityNote: 'LIVE IN MVP: Deterministic rule engine + Firestore/localStorage persistence.',
  },
  {
    activityNumber: 4,
    activityTitle: '4. Save Opportunities & Follow Recurring Programs',
    userQuestionAnswered: 'What is closing soon and what recurring programs should I prepare for next?',
    backboneTasks: ['Bookmark active opportunity', 'Follow recurring annual cohort', 'Review historical opening window'],
    mvpSliceStories: ['US-D01: Recurring Program Radar with historical vs. official date labels'],
    nextReleaseStories: ['60-day pre-window email/WhatsApp alert trigger'],
    laterEnhancements: ['Past cohort archive (previous year cutoff & project showcase links)'],
    deferredItems: ['In-app peer study groups'],
    technicalRealityNote: 'LIVE IN MVP: Bookmarking & Following persist in Firestore/localStorage.',
  },
  {
    activityNumber: 5,
    activityTitle: '5. Prepare & Apply Externally on Official Source',
    userQuestionAnswered: 'What should I verify before applying, and is this the genuine official link?',
    backboneTasks: ['Check required skills & exam rules', 'Verify source type & last-checked date', 'Open canonical official URL'],
    mvpSliceStories: ['US-G01: Skill gap & beginner lens', 'Direct 1-click official URL routing'],
    nextReleaseStories: ['Opportunity-specific document checklist (NOC, LoR, SOP, Transcript)'],
    laterEnhancements: ['1-page printable preparation brief'],
    deferredItems: ['Browser extension for automatic ATS form filling'],
    technicalRealityNote: 'LIVE IN MVP: Direct canonical outbound links with `rel="noopener noreferrer"`.',
  },
  {
    activityNumber: 6,
    activityTitle: '6. Track Applications & Export Deadlines',
    userQuestionAnswered: 'Which opportunities did I save or apply to, and what action is due next?',
    backboneTasks: ['Move stage (Saved → Preparing → Applied → Interview → Outcome)', 'Add notes', 'Export .ics calendar'],
    mvpSliceStories: ['US-E01: Manual pipeline tracker, notes, and `.ics` calendar file download'],
    nextReleaseStories: ['Custom reminder date per tracked card'],
    laterEnhancements: ['CSV export of application history'],
    deferredItems: ['Automated Gmail / ATS inbox scraping for interview status (High privacy risk — Deferred)'],
    technicalRealityNote: 'LIVE IN MVP: Firestore-backed manual tracker + real `.ics` file download.',
  },
  {
    activityNumber: 7,
    activityTitle: '7. Report Issues & Administer Verification Quality',
    userQuestionAnswered: 'What happens if a link breaks, a deadline changes, or a listing looks suspicious?',
    backboneTasks: ['Submit 2-click student issue report', 'Admin reviews report & re-verifies or expires listing'],
    mvpSliceStories: ['US-F01: Student issue reporting modal', 'US-H01: Admin verification & moderation console'],
    nextReleaseStories: ['Automated HTTP link-health background cron check'],
    laterEnhancements: ['Server-side Gemini PDF circular field extractor inside Admin modal'],
    deferredItems: ['Public employer self-serve billing portal'],
    technicalRealityNote: 'LIVE IN MVP: Student reports write to Firestore `reports` and Admin console updates `opportunities`.',
  },
];
