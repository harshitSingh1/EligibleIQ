import { PersonaCode } from '@/lib/user-personas-data';

export type JourneyStageName =
  | 'Awareness'
  | 'Entry'
  | 'Discovery'
  | 'Evaluation'
  | 'Decision'
  | 'Action'
  | 'Follow-up'
  | 'Return';

export interface JourneyStageDetail {
  stage: JourneyStageName;
  screenEncountered: string;
  userAction: string;
  informationDisplayed: string;
  systemResponse: string;
  userEmotionAndConfusion: string;
  abandonmentRiskAndMitigation: string;
}

export interface EndToEndUserJourney {
  id: string;
  journeyNumber: number;
  title: string;
  personaCode: PersonaCode | 'ALL';
  personaAndContext: string;
  trigger: string;
  userGoal: string;
  entryPoint: string;
  decisionsAndBranches: string[];
  failureScenarios: string[];
  recoveryPaths: string[];
  signupOrAccountRequirements: string;
  trustSignalsRequired: string[];
  notificationsBehavior: string;
  successfulEndState: string;
  measurableSuccessCriteria: string;
  stages: JourneyStageDetail[];
}

export interface EdgeCaseBehaviorItem {
  id: string;
  caseNumber: number;
  scenarioTitle: string;
  category:
    | 'Discovery & Profile States'
    | 'Eligibility & Deadline Ambiguity'
    | 'Link Health & Data Integrity'
    | 'Connectivity, Auth & Scale';
  whatUserSees: string;
  availableAction: string;
  whatHappensToSavedData: string;
  whetherAlertIsSent: string;
  whatSystemMustNeverFalselyClaim: string;
}

export const END_TO_END_USER_JOURNEYS: EndToEndUserJourney[] = [
  {
    id: 'journey-1',
    journeyNumber: 1,
    title: 'Journey 1: First-Year Student Discovers MaukaLoop Without Signup Friction',
    personaCode: 'A',
    personaAndContext:
      'Persona A (First-Year Explorer, Class of 2029 B.Tech student) browsing on a smartphone in their hostel room after hearing seniors talk about summer programs.',
    trigger:
      'A classmate forwards a link to MaukaLoop in the 1st-year college WhatsApp group saying "Check what 1st years can apply to right now."',
    userGoal:
      'Find out within 60 seconds if there is any legitimate opportunity open to a first-year student with zero work experience.',
    entryPoint: 'Direct landing on Opportunity Radar (`/` tab `discover`) on mobile web.',
    decisionsAndBranches: [
      'Branch 1 (Selects "First Year" in Hero Passport or "First-Year Friendly" lens): Immediately filters out final-year-only full-time jobs.',
      'Branch 2 (Inspects a Virtual Simulation vs. Paid Scholarship): Reads the category label so they understand whether it is a self-paced simulation or financial aid.',
      'Branch 3 (Clicks Save while signed out): Item saves to local browser state; gentle banner explains Google Sign-In is optional for cross-device sync.',
    ],
    failureScenarios: [
      'User lands and sees 5 consecutive "Final Year 2027 SDE" listings and assumes the site is only for seniors.',
      'User mistakes a self-paced virtual job simulation for a paid summer internship.',
    ],
    recoveryPaths: [
      '1-click "First-Year Friendly" lens pill right above the feed immediately surfaces beginner-eligible opportunities.',
      'Explicit category label + compensation type badge (`Virtual Job Simulation · Free Certificate` vs. `Scholarship · Grant`) prevents confusion.',
    ],
    signupOrAccountRequirements:
      'ZERO signup required to browse, filter, inspect eligibility rules, open official URLs, or save locally in the current browser.',
    trustSignalsRequired: [
      'Explicit "Eligible based on your profile" indicator once "First Year" is selected.',
      'Source classification (`Official source` / `Verified partner`) and `Last Checked` date.',
      'Zero paid-course popup ads.',
    ],
    notificationsBehavior:
      'No push/email prompt on first visit; only offered after the user saves an opportunity or follows a recurring program.',
    successfulEndState:
      'Student discovers a beginner-eligible program they did not know existed, understands the eligibility rules, saves it to their tracker, and optionally signs in later.',
    measurableSuccessCriteria:
      'Time to first beginner filter/save < 60 seconds; bounce rate before first interaction < 30%.',
    stages: [
      {
        stage: 'Awareness',
        screenEncountered: 'WhatsApp / Peer Link Preview',
        userAction: 'Taps shared link from college coding club group.',
        informationDisplayed: 'Title: "MaukaLoop — Never find out too late."',
        systemResponse: 'Loads lightweight mobile-first Opportunity Radar without splash screen or login wall.',
        userEmotionAndConfusion: 'Curious but skeptical ("Probably another site for 4th years or a course seller").',
        abandonmentRiskAndMitigation: 'Risk: Login wall on entry. Mitigation: 100% open anonymous access.',
      },
      {
        stage: 'Entry',
        screenEncountered: 'Opportunity Radar Hero & Quick Passport Box',
        userAction: 'Changes Academic Stage dropdown to "First Year" (Class of 2029).',
        informationDisplayed: 'Audience callout updates: "Start early. Discover beginner-friendly programs, virtual simulations, and student opportunities from your first year."',
        systemResponse: 'Recalculates eligibility across all listings in <50ms; updates Eligible counter.',
        userEmotionAndConfusion: 'Relieved that First Year is a first-class option.',
        abandonmentRiskAndMitigation: 'Risk: Long 10-field form. Mitigation: Single dropdown change updates the entire feed.',
      },
      {
        stage: 'Discovery',
        screenEncountered: 'Filtered Opportunity Feed ("Recommended" / "First-Year Friendly" Lens)',
        userAction: 'Scrolls through 4 beginner-eligible cards (Scholarship, Virtual Simulation, Beginner Hackathon, Open-Source Prep).',
        informationDisplayed: 'Card shows Title, Organization, Explicit Category Label, Deadline countdown, and "Eligible based on your profile".',
        systemResponse: 'Hides incompatible final-year placement drives.',
        userEmotionAndConfusion: 'Excited ("I didn’t know Reliance/AICTE scholarships and open-source prep were open to 1st years").',
        abandonmentRiskAndMitigation: 'Risk: Confusing simulations with jobs. Mitigation: Distinct category + compensation labels.',
      },
      {
        stage: 'Evaluation',
        screenEncountered: 'Opportunity Detail Drawer',
        userAction: 'Taps "Inspect Eligibility & Details" on a card.',
        informationDisplayed: 'Rule-by-rule checklist (`Academic Stage: First Year ✓`, `Experience: 0 months ✓`), Source Name, and `Last Checked` date.',
        systemResponse: 'Opens drawer with plain-language explanation.',
        userEmotionAndConfusion: 'Confident that they genuinely qualify.',
        abandonmentRiskAndMitigation: 'Risk: Jargon. Mitigation: Plain-English rule explanations.',
      },
      {
        stage: 'Decision',
        screenEncountered: 'Detail Drawer Action Bar',
        userAction: 'Taps "Save to Tracker" and then "Official Source".',
        informationDisplayed: 'Toast: "Saved to Tracker. Sign in anytime to sync across devices."',
        systemResponse: 'Persists item in local tracker state and opens canonical official portal in a new tab.',
        userEmotionAndConfusion: 'Empowered; zero pressure to hand over phone number or pay.',
        abandonmentRiskAndMitigation: 'Risk: Forced login on Save. Mitigation: Local-first save with optional Google sync.',
      },
    ],
  },
  {
    id: 'journey-2',
    journeyNumber: 2,
    title: 'Journey 2: Second-Year Student Prepares for an Upcoming Recurring Program',
    personaCode: 'B',
    personaAndContext:
      'Persona B (Second-Year Opportunity Builder, Class of 2028 B.Tech CSE) wanting to apply for research fellowships (IASc/IIT), corporate student cohorts (STEP/WoW), and open-source stipends (GSoC).',
    trigger:
      'Clicks the "2nd-Year B.Tech Signature Demo" or configures her Opportunity Passport for Second Year · Batch 2028.',
    userGoal:
      'Identify both currently open 2nd-year programs and recurring annual cohorts whose preparation window is open now so she can prepare her LoR and GitHub portfolio in time.',
    entryPoint: 'Opportunity Radar → "Recurring Programs" lens or Collections tab.',
    decisionsAndBranches: [
      'Branch 1 (Currently Open Listing): Saves directly to Tracker under "Preparing" stage and exports `.ics` deadline.',
      'Branch 2 (Recurring Program in Preparation Window): Sees that next cycle dates are "Estimated from historical cycle" (not officially confirmed yet) and clicks "Follow Cycle".',
    ],
    failureScenarios: [
      'Student mistakes a historical opening month ("Typically opens in January–February") for a confirmed official deadline.',
      'Student waits until the application opens to request a faculty Recommendation Letter and misses the window.',
    ],
    recoveryPaths: [
      'UI explicitly badges recurring items as `Estimated from historical cycle` and displays the concrete `prepChecklist` (e.g., "Shortlist 2 organizations, make 1–2 introductory PRs") 60 days ahead.',
    ],
    signupOrAccountRequirements:
      'Works in local state immediately; Google Sign-In recommended to persist `followedPrograms` across laptop and phone.',
    trustSignalsRequired: [
      'Explicit distinction between `Officially announced` deadlines and `Estimated from historical cycle` windows.',
      'Link to official program homepage so the student can inspect past cohorts.',
    ],
    notificationsBehavior:
      'User follows the recurring program; system records preference to notify when the official announcement is verified.',
    successfulEndState:
      'Student saves 2 open opportunities to her Tracker ("Preparing") and follows 2 recurring annual programs with a clear checklist of what to prepare before the window opens.',
    measurableSuccessCriteria:
      '>= 25% of 2nd-year users interact with both active listings and the Recurring Program Radar.',
    stages: [
      {
        stage: 'Entry',
        screenEncountered: 'Opportunity Radar Hero / 2nd-Year Signature Preset',
        userAction: 'Activates Second Year · B.Tech CSE · Class of 2028 profile.',
        informationDisplayed: 'Live counter shows Eligible matches and Closing Soon count.',
        systemResponse: 'Prioritizes 2nd-year internships, research fellowships, and student programs.',
        userEmotionAndConfusion: 'Focused and ready to plan her semester.',
        abandonmentRiskAndMitigation: 'Mitigated by instant 1-click preset.',
      },
      {
        stage: 'Discovery',
        screenEncountered: 'Opportunity Radar + Recurring Program Radar Section',
        userAction: 'Reviews active cards, then switches to the "Recurring Programs" lens.',
        informationDisplayed: 'Shows active listings separately from "Preparation Windows for Recurring Annual Programs".',
        systemResponse: 'Renders historical window month, preparation window advice, and `prepChecklist`.',
        userEmotionAndConfusion: 'Appreciates knowing about GSoC/STEP/IASc months before the rush.',
        abandonmentRiskAndMitigation: 'Risk: Thinking the window is already closed forever. Mitigation: Clear "Preparation Window" framing.',
      },
      {
        stage: 'Evaluation',
        screenEncountered: 'Recurring Program Card (e.g., GSoC / Google STEP / IASc Fellowship)',
        userAction: 'Reads the historical cycle note and preparation checklist.',
        informationDisplayed: 'Explicit notice: "Historical Window (Not a confirmed future date) · Typical Opens: Jan–Feb · Prep Window: Oct–Jan".',
        systemResponse: 'Displays 3 actionable preparation steps without promising an exact future opening day.',
        userEmotionAndConfusion: 'Trusts the platform because it is honest about historical vs. confirmed dates.',
        abandonmentRiskAndMitigation: 'Zero false date promises.',
      },
      {
        stage: 'Action',
        screenEncountered: 'Recurring Program Card & Tracker Tab',
        userAction: 'Clicks "Follow Cycle" and moves an open research fellowship to "Preparing" in Tracker.',
        informationDisplayed: 'Button updates to "Following Cycle"; Tracker shows item under "Preparing".',
        systemResponse: 'Saves `followedPrograms` and Tracker stage.',
        userEmotionAndConfusion: 'Organized and ahead of schedule.',
        abandonmentRiskAndMitigation: 'Immediate visual feedback in Tracker.',
      },
    ],
  },
  {
    id: 'journey-3',
    journeyNumber: 3,
    title: 'Journey 3: Final-Year Student Searches for Off-Campus Jobs & Internships',
    personaCode: 'C',
    personaAndContext:
      'Persona C (Final-Year Placement Seeker, Class of 2027 B.Tech ECE/CSE) looking for verified off-campus drives and 6-month internships.',
    trigger:
      'Checks MaukaLoop during placement season to find newly discovered drives closing this week.',
    userGoal:
      'Filter out 2025/2026-only and 1st/2nd-year listings, verify branch eligibility, open the official employer portal directly, and log the application.',
    entryPoint: 'Opportunity Radar with filters `Stage: Final Year` and `Batch: 2027`.',
    decisionsAndBranches: [
      'Branch 1 (`Eligible based on your profile`): Clicks "Official Source" immediately and marks as `Applied` in Tracker.',
      'Branch 2 (`Check one requirement` — e.g., missing one optional skill): Reviews the drawer to decide whether to tailor his resume before applying.',
    ],
    failureScenarios: [
      'External employer closes a rolling off-campus drive early due to high applicant volume.',
    ],
    recoveryPaths: [
      'Student clicks "Report Issue → Expired early" right from the card/drawer, alerting admins and fellow students.',
    ],
    signupOrAccountRequirements:
      'Optional Google Sign-In to persist his 20+ tracked off-campus applications in Firestore.',
    trustSignalsRequired: [
      'Canonical employer domain (`Official source`), `Last Checked` date, and explicit compensation/CTC display.',
    ],
    notificationsBehavior:
      'Sets Digest Frequency to `Closing-Soon Reminders Only (72h & 24h prior)` so he only gets pinged for saved drives.',
    successfulEndState:
      'Applies to 3 verified off-campus drives on their official portals in 15 minutes and logs all 3 in his Tracker.',
    measurableSuccessCriteria:
      '0% incompatible batch listings in filtered view; >= 35% official-link CTR from inspected drawers.',
    stages: [
      {
        stage: 'Entry',
        screenEncountered: 'Opportunity Radar Filter Bar',
        userAction: 'Selects `Final Year`, `Batch 2027`, and sorts by `Deadline (Urgency)`.',
        informationDisplayed: 'Filtered count and active filter summary.',
        systemResponse: 'Removes all 1st/2nd-year only and older graduate batch listings.',
        userEmotionAndConfusion: 'Fast relief—no clutter.',
        abandonmentRiskAndMitigation: 'Instant client-side filter response.',
      },
      {
        stage: 'Evaluation',
        screenEncountered: 'Opportunity Card & Detail Drawer',
        userAction: 'Checks degree/branch rules, required skills, and compensation.',
        informationDisplayed: 'Plain-language eligibility audit + `Official source` badge + `Last Checked` date.',
        systemResponse: 'Highlights exact matched criteria.',
        userEmotionAndConfusion: 'High confidence to invest 15 minutes filling the external ATS form.',
        abandonmentRiskAndMitigation: 'Zero ad-wall redirects.',
      },
      {
        stage: 'Action',
        screenEncountered: 'External Official Career Portal + MaukaLoop Tracker',
        userAction: 'Submits application on official site, returns to MaukaLoop, and sets status to `Applied`.',
        informationDisplayed: 'Tracker card moves to `Applied` column/filter with timestamp.',
        systemResponse: 'Persists status and notes.',
        userEmotionAndConfusion: 'In control of placement pipeline.',
        abandonmentRiskAndMitigation: '1-click stage selector right on the Tracker row.',
      },
    ],
  },
  {
    id: 'journey-4',
    journeyNumber: 4,
    title: 'Journey 4: Recent Graduate Tracks an External Application Across Stages',
    personaCode: 'D',
    personaAndContext:
      'Persona D (Recent Graduate, Class of 2026) managing 15 active entry-level job and apprenticeship applications.',
    trigger:
      'Receives an online coding assessment (OA) email from a company she applied to via MaukaLoop 4 days ago.',
    userGoal:
      'Update her application stage from `Applied` to `Assessment`, record the test date in notes, and export her deadlines to her calendar.',
    entryPoint: 'Top Navigation → `Tracker` tab.',
    decisionsAndBranches: [
      'Branch 1 (Manual Status Update): User selects `Assessment` or `Interview` from the stage dropdown and saves personal notes.',
      'Branch 2 (Calendar Export): User clicks `Export .ics Calendar` to add deadlines to Google/Apple/Outlook Calendar.',
    ],
    failureScenarios: [
      'User assumes MaukaLoop automatically reads her Gmail or the employer’s Workday portal to update interview status.',
    ],
    recoveryPaths: [
      'Clear UI copy in Tracker: "External applications happen on official employer portals. Update your stage manually here to keep your personal pipeline organized."',
    ],
    signupOrAccountRequirements:
      'Works in `localStorage` for anonymous users; Google Sign-In syncs to Firestore `applications` collection.',
    trustSignalsRequired: [
      'Transparent distinction between what MaukaLoop tracks automatically (official listing deadline & verification status) vs. what the user logs manually (their personal application stage and notes).',
    ],
    notificationsBehavior:
      'Closing-soon reminders stop once the user marks an opportunity as `Applied`, `Rejected`, or `Withdrawn`.',
    successfulEndState:
      'Graduate has an up-to-date, honest record of every external application, assessment note, and exported `.ics` calendar.',
    measurableSuccessCriteria:
      '>= 30% of Tracker users update an opportunity stage beyond `Saved`.',
    stages: [
      {
        stage: 'Entry',
        screenEncountered: 'Application Tracker Tab',
        userAction: 'Opens Tracker tab and locates the saved company row.',
        informationDisplayed: 'Stage summary counters (`Saved`, `Preparing`, `Applied`, `Assessment`, `Interview`, `Offer`, `Rejected`, `Withdrawn`).',
        systemResponse: 'Loads user’s tracked applications sorted by deadline.',
        userEmotionAndConfusion: 'Clear overview of all active applications.',
        abandonmentRiskAndMitigation: 'Explicit note explaining manual stage control.',
      },
      {
        stage: 'Action',
        screenEncountered: 'Tracker Row Controls',
        userAction: 'Changes stage dropdown from `Applied` to `Assessment` and enters note: "HackerRank OA due Nov 14, 6 PM".',
        informationDisplayed: 'Updated stage badge and saved note.',
        systemResponse: 'Saves update to Firestore / localStorage and displays confirmation toast.',
        userEmotionAndConfusion: 'Reassured that her notes are safely stored.',
        abandonmentRiskAndMitigation: 'Instant auto-save on dropdown/note blur.',
      },
      {
        stage: 'Follow-up',
        screenEncountered: 'Tracker Header Action (`Export .ics Calendar`)',
        userAction: 'Clicks `Export .ics Calendar`.',
        informationDisplayed: 'Downloads `maukaloop-opportunity-calendar.ics`.',
        systemResponse: 'Generates standard RFC-5545 `.ics` file with official URLs in event descriptions.',
        userEmotionAndConfusion: 'Delighted by practical utility without intrusive inbox permissions.',
        abandonmentRiskAndMitigation: 'Zero OAuth scope creep.',
      },
    ],
  },
  {
    id: 'journey-5',
    journeyNumber: 5,
    title: 'Journey 5: Exam-Qualified Candidate Evaluates an Official Notification',
    personaCode: 'E',
    personaAndContext:
      'Persona E (GATE / CSIR-NET Qualified Candidate) searching for national lab (ISRO/DRDO/CSIR), PSU, or institutional research openings.',
    trigger:
      'Toggles `GATE` or `UGC-NET / CSIR-NET` in his Opportunity Passport.',
    userGoal:
      'Find active official notifications that accept his examination, inspect what is confirmed vs. what requires manual PDF verification, and open the official `.gov.in` / `.ac.in` notice.',
    entryPoint: 'Opportunity Passport → Qualified National Examinations → Opportunity Radar.',
    decisionsAndBranches: [
      'Branch 1 (Exam & Degree Match): Card shows `Eligible based on your profile` or `Check one requirement` with explicit instructions to verify discipline code/cutoff on the official PDF.',
      'Branch 2 (Exam Not Qualified): If a user without GATE views a GATE-mandatory listing, it clearly states `Requires qualification: GATE`.',
    ],
    failureScenarios: [
      'Platform falsely implies that merely holding a GATE scorecard guarantees an interview regardless of discipline paper code or cutoff rank.',
    ],
    recoveryPaths: [
      'Eligibility drawer explicitly states: "Matched GATE qualification in your Passport. Always verify exact paper code, score cutoff, and age/category rules on the official notification before applying."',
    ],
    signupOrAccountRequirements: 'No signup required to filter by exam or open official notifications.',
    trustSignalsRequired: [
      '`Official source` classification, exact source name (e.g., ISRO / CSIR / AICTE), `Last Checked` date, and direct `.gov.in` / `.ac.in` link.',
    ],
    notificationsBehavior: 'Optional digest for new Government & Research Fellowships matching his exam.',
    successfulEndState:
      'Candidate reviews the structured summary, confirms his exam and degree match, and opens the official government notification page with realistic expectations.',
    measurableSuccessCriteria:
      '100% of exam-restricted listings explicitly surface the `requiredExam` rule in the eligibility breakdown.',
    stages: [
      {
        stage: 'Entry',
        screenEncountered: 'Opportunity Passport (Qualified National Examinations)',
        userAction: 'Selects `GATE` (or `UGC-NET / CSIR-NET`).',
        informationDisplayed: 'Active exam badge in Passport.',
        systemResponse: 'Updates eligibility evaluations for all exam-linked opportunities.',
        userEmotionAndConfusion: 'Pleased to see national exams treated as structured credentials.',
        abandonmentRiskAndMitigation: '1-click toggle buttons.',
      },
      {
        stage: 'Evaluation',
        screenEncountered: 'Opportunity Detail Drawer (Government / Research Listing)',
        userAction: 'Inspects eligibility rules and source provenance.',
        informationDisplayed: 'Shows `Required Exam: GATE ✓`, eligible degrees, stipend/pay scale, and official portal URL.',
        systemResponse: 'Displays transparent verification caveat to check paper-specific cutoffs in the official notice.',
        userEmotionAndConfusion: 'High respect for the platform’s accuracy and restraint.',
        abandonmentRiskAndMitigation: 'Never overpromises selection.',
      },
      {
        stage: 'Action',
        screenEncountered: 'Detail Drawer Primary CTA',
        userAction: 'Clicks "Open Official Application Page".',
        informationDisplayed: 'Direct `.gov.in` / `.ac.in` destination URL.',
        systemResponse: 'Opens official portal in new tab.',
        userEmotionAndConfusion: 'Zero clickbait friction.',
        abandonmentRiskAndMitigation: 'Direct canonical routing.',
      },
    ],
  },
  {
    id: 'journey-6',
    journeyNumber: 6,
    title: 'Journey 6: Working Professional Filters Out Student-Only Noise',
    personaCode: 'F',
    personaAndContext:
      'Persona F (Early-Career Working Professional with 20 months experience) checking if MaukaLoop has relevant fellowships, open-source cohorts, or early-career roles.',
    trigger:
      'Selects `Early Professional (1-3 yrs)` and sets `Experience: 20 months` in Opportunity Passport.',
    userGoal:
      'See only opportunities that accept working professionals with 1–3 years experience, while suppressing undergraduate-only internships and campus contests.',
    entryPoint: 'Opportunity Radar Hero Passport Selector → `Early Professional (1-3 yrs)`.',
    decisionsAndBranches: [
      'Branch 1 (Activates "Recommended" Lens): Undergraduate-only listings (`First Year`, `Second Year`, `Third Year` only) are automatically excluded.',
      'Branch 2 (Configures Alerts): Sets Digest Frequency to `Weekly` or `Closing-Soon Reminders Only` with Quiet Hours.',
    ],
    failureScenarios: [
      'User is bombarded with 1st-year virtual simulations or campus ambassador roles.',
    ],
    recoveryPaths: [
      '`evaluateEligibility` marks undergraduate-only roles as `Not eligible based on the listed criteria` and hides them whenever the `Recommended` lens is active.',
    ],
    signupOrAccountRequirements: 'Optional sign-in to save professional profile and digest settings.',
    trustSignalsRequired: [
      'Explicit `Maximum Experience` and `Academic Stage` rule check showing the role accepts `Early Professional (1-3 yrs)`.',
    ],
    notificationsBehavior: 'Strict adherence to `Weekly` or `Closing-Soon Only` digest preference.',
    successfulEndState:
      'Professional sees a clean, low-volume list of eligible fellowships and early-career roles without student clutter.',
    measurableSuccessCriteria:
      '0 student-only listings shown as Eligible when `Early Professional (1-3 yrs)` is selected.',
    stages: [
      {
        stage: 'Entry',
        screenEncountered: 'Opportunity Radar Hero Passport Box',
        userAction: 'Selects `Early Professional (1-3 yrs)` and `20 months` experience.',
        informationDisplayed: 'Audience message updates for Early Professionals.',
        systemResponse: 'Marks undergraduate-only listings as `Not eligible based on the listed criteria`.',
        userEmotionAndConfusion: 'Relieved that the platform understands he is no longer an undergrad.',
        abandonmentRiskAndMitigation: 'Immediate stage-aware filtering.',
      },
      {
        stage: 'Discovery',
        screenEncountered: 'Recommended Lens Feed',
        userAction: 'Clicks "Explore opportunities" (Recommended Lens).',
        informationDisplayed: 'Displays only opportunities where `Early Professional (1-3 yrs)` and `<= maxExperienceMonths` match.',
        systemResponse: 'Suppresses incompatible student-only cards.',
        userEmotionAndConfusion: 'Focused, high-signal browsing.',
        abandonmentRiskAndMitigation: 'Honest count even if fewer professional listings exist.',
      },
    ],
  },
  {
    id: 'journey-7',
    journeyNumber: 7,
    title: 'Journey 7: A Saved Opportunity Passes Its Deadline or Closes',
    personaCode: 'B',
    personaAndContext:
      'Any user who bookmarked an opportunity 10 days ago and returns after the official deadline has passed.',
    trigger:
      'Official deadline date passes (`getDeadlineMetrics(deadline).isExpired === true`) or admin marks listing `expired`.',
    userGoal:
      'Understand clearly that the opportunity has closed without losing personal tracker history or notes, and see if a future cycle can be followed.',
    entryPoint: 'Opportunity Radar or Application Tracker tab.',
    decisionsAndBranches: [
      'Branch 1 (Default Discovery Feed): Expired opportunity is automatically removed from the active public discovery feed so new visitors never waste clicks on closed links.',
      'Branch 2 (User’s Saved Tracker): Item remains visible in the user’s personal Tracker with an explicit `Deadline passed` label so their historical notes and `Applied` records are never silently deleted.',
      'Branch 3 (Recurring vs. One-Off): Only if the opportunity is a verified recurring annual program, offer "Follow Next Cycle" in the Recurring Radar—never imply that every one-off job will reopen.',
    ],
    failureScenarios: [
      'Silently deleting a user’s saved application row when the deadline passes, erasing their interview notes.',
      'Keeping an expired opportunity in the main active discovery feed as if it were still open.',
    ],
    recoveryPaths: [
      'Separate public discovery visibility (`!metrics.isExpired`) from personal Tracker persistence (always preserved until user deletes).',
    ],
    signupOrAccountRequirements: 'Preserved in both local storage and Firestore Tracker.',
    trustSignalsRequired: [
      'Explicit `Deadline passed` status in Tracker; no false promise that a closed job drive will reopen.',
    ],
    notificationsBehavior: 'No closing-soon alerts are sent once a deadline has passed.',
    successfulEndState:
      'Active discovery feed stays 100% fresh while the user’s personal Tracker preserves their historical application record accurately.',
    measurableSuccessCriteria:
      '0 expired listings in active public feed; 0 involuntary data loss of saved Tracker notes.',
    stages: [
      {
        stage: 'Entry',
        screenEncountered: 'Opportunity Radar vs. Tracker Tab',
        userAction: 'Returns to MaukaLoop after an opportunity’s deadline date.',
        informationDisplayed: 'Main Radar hides the expired item; Tracker retains the user’s saved row marked `Deadline passed`.',
        systemResponse: '`activePublicOpportunities` filters out expired items automatically.',
        userEmotionAndConfusion: 'Trusts that the main feed is clean while their personal log is safe.',
        abandonmentRiskAndMitigation: 'Never delete user notes without permission.',
      },
      {
        stage: 'Decision',
        screenEncountered: 'Tracker Row / Recurring Program Radar',
        userAction: 'Updates status to `Applied` (if submitted in time) or removes item from Tracker; optionally follows recurring cycle if applicable.',
        informationDisplayed: 'Clear stage selector and remove button.',
        systemResponse: 'Updates user’s personal Tracker record.',
        userEmotionAndConfusion: 'Clean closure.',
        abandonmentRiskAndMitigation: 'Does not falsely claim one-off jobs will reopen next year.',
      },
    ],
  },
  {
    id: 'journey-8',
    journeyNumber: 8,
    title: 'Journey 8: Student Reports an Incorrect, Broken, or Suspicious Listing',
    personaCode: 'C',
    personaAndContext:
      'Student discovers that an external application link is returning a 404, closed early, has a wrong deadline, or asks for an undisclosed registration fee.',
    trigger:
      'Student clicks "Official Source", notices a discrepancy on the external site, and clicks the flag icon (`Report Issue`) on the MaukaLoop card or detail drawer.',
    userGoal:
      'Alert the platform in under 15 seconds so other students do not waste time or fall for a questionable listing.',
    entryPoint: 'Flag icon (`Report Issue`) on any Opportunity Card or Detail Drawer.',
    decisionsAndBranches: [
      'Branch 1 (Student Submits Report): Selects reason (`Broken link`, `Wrong deadline`, `Suspicious / Scam`, `Eligibility mismatch`, `Expired early`), adds optional note, and submits.',
      'Branch 2 (Admin Governance Review): Admin inspects the report in `Strategy & Governance → Source Verification & Admin Governance`, verifies the external URL, and either clicks `Re-verify Today` (if fixed), `Mark Expired` (if closed), or resolves the report.',
    ],
    failureScenarios: [
      'Platform claims "100% Scam-Proof AI Guarantee" or ignores user reports.',
    ],
    recoveryPaths: [
      'Honest confirmation message: "Issue report submitted to verification queue. Thank you for helping keep listings accurate." Admin console surfaces open reports immediately.',
    ],
    signupOrAccountRequirements:
      'Works for both anonymous and signed-in users so reporting friction is minimal.',
    trustSignalsRequired: [
      'Visible report modal with concrete reasons, immediate toast confirmation, and transparent Admin Moderation queue.',
    ],
    notificationsBehavior:
      'Toast confirmation on submission; admin queue counter increments immediately.',
    successfulEndState:
      'Flagged listing is reviewed in the Admin Governance console, marked expired or updated, and the issue report is marked `resolved`.',
    measurableSuccessCriteria:
      'Report submission takes <= 2 clicks; 100% of reports appear in the Admin Governance queue.',
    stages: [
      {
        stage: 'Evaluation',
        screenEncountered: 'Opportunity Card / Detail Drawer',
        userAction: 'Notices an issue on the external page and clicks the Flag (`Report`) button.',
        informationDisplayed: 'Report modal with 5 structured reasons and optional details field.',
        systemResponse: 'Opens lightweight report modal.',
        userEmotionAndConfusion: 'Glad there is an easy way to flag bad links.',
        abandonmentRiskAndMitigation: 'No mandatory essay required to submit a flag.',
      },
      {
        stage: 'Action',
        screenEncountered: 'Report Modal',
        userAction: 'Selects `Expired early` or `Suspicious / Scam` and clicks "Submit Report".',
        informationDisplayed: 'Toast: "Issue report submitted to verification queue."',
        systemResponse: 'Creates record in Firestore `reports` collection (or local state).',
        userEmotionAndConfusion: 'Heard and respected.',
        abandonmentRiskAndMitigation: 'Instant submission.',
      },
      {
        stage: 'Follow-up',
        screenEncountered: 'Strategy & Governance → Source Verification & Admin Governance',
        userAction: 'Admin reviews the open report, clicks "Mark Expired" on the listing, and clicks "Mark Resolved" on the report.',
        informationDisplayed: 'Listing status changes to `expired` (removed from public feed); report status changes to `resolved`.',
        systemResponse: 'Updates Firestore/state immediately.',
        userEmotionAndConfusion: 'Ecosystem trust maintained.',
        abandonmentRiskAndMitigation: 'Closed-loop governance.',
      },
    ],
  },
];

export const CORE_STATES_AND_EDGE_CASES: EdgeCaseBehaviorItem[] = [
  {
    id: 'ec-01',
    caseNumber: 1,
    scenarioTitle: 'No opportunities match a user’s current filter or profile',
    category: 'Discovery & Profile States',
    whatUserSees:
      'Plain-language empty state: "No active opportunities match this exact filter combination right now" alongside the count of total active listings and which filter is most restrictive.',
    availableAction:
      '1-click "Reset All Filters" button or "Switch to All Active Opportunities" lens.',
    whatHappensToSavedData: 'Opportunity Passport and saved Tracker items remain completely untouched.',
    whetherAlertIsSent: 'No alert is sent.',
    whatSystemMustNeverFalselyClaim:
      'Never display incompatible or expired listings disguised as matches just to fill the screen.',
  },
  {
    id: 'ec-02',
    caseNumber: 2,
    scenarioTitle: 'User has not completed their Opportunity Passport profile',
    category: 'Discovery & Profile States',
    whatUserSees:
      'Full access to all active opportunities using sensible default stage/batch settings, with a non-intrusive inline prompt in the Hero Passport card showing how editing stage/batch refines matches.',
    availableAction:
      'Browse freely, use 2-click Stage/Batch selectors in Hero, or open Opportunity Passport tab when ready.',
    whatHappensToSavedData: 'Default/partial profile is stored locally until edited.',
    whetherAlertIsSent: 'No "Complete your profile!" nagging emails.',
    whatSystemMustNeverFalselyClaim:
      'Never block discovery behind a mandatory multi-step onboarding wall.',
  },
  {
    id: 'ec-03',
    caseNumber: 3,
    scenarioTitle: 'Eligibility criteria are partially ambiguous or require confirmation',
    category: 'Eligibility & Deadline Ambiguity',
    whatUserSees:
      'Amber label: `Check one requirement` (for 1 item to verify) or `Potential match` (for 2+ items), with the exact unconfirmed criteria listed in the detail drawer.',
    availableAction:
      'Open detail drawer to read the specific caveat and click `Official Source` to verify on the primary notice.',
    whatHappensToSavedData: 'Can be saved and tracked normally.',
    whetherAlertIsSent: 'Included in digests only as a clearly labeled "Potential match".',
    whatSystemMustNeverFalselyClaim:
      'Never label an ambiguous listing as "Eligible based on your profile" or claim 100% guaranteed eligibility.',
  },
  {
    id: 'ec-04',
    caseNumber: 4,
    scenarioTitle: 'Deadline is missing or rolling ("Apply ASAP")',
    category: 'Eligibility & Deadline Ambiguity',
    whatUserSees:
      '`Rolling / Open until filled` label instead of a fabricated countdown timer, paired with the `Last Checked` verification date.',
    availableAction:
      'Apply early on the official portal or save to Tracker.',
    whatHappensToSavedData: 'Saved in Tracker with `Rolling` deadline indicator.',
    whetherAlertIsSent: 'No fake "24h closing" countdown alert is sent for rolling listings.',
    whatSystemMustNeverFalselyClaim:
      'Never invent an arbitrary closing date when the official source has not announced one.',
  },
  {
    id: 'ec-05',
    caseNumber: 5,
    scenarioTitle: 'An opportunity’s official deadline has passed',
    category: 'Eligibility & Deadline Ambiguity',
    whatUserSees:
      'Automatically hidden from the active Opportunity Radar discovery feed. If the user had already saved it in their Tracker, it shows `Deadline passed` in the Tracker.',
    availableAction:
      'Update final status (`Applied`, `Offer`, `Rejected`) or remove from Tracker.',
    whatHappensToSavedData: 'Personal Tracker notes and status history are preserved.',
    whetherAlertIsSent: 'Closing-soon reminders are automatically suppressed.',
    whatSystemMustNeverFalselyClaim:
      'Never show an expired opportunity as "Open" in active discovery, and never imply every expired job will reopen next year.',
  },
  {
    id: 'ec-06',
    caseNumber: 6,
    scenarioTitle: 'A recurring program’s next cycle is only predicted from history',
    category: 'Eligibility & Deadline Ambiguity',
    whatUserSees:
      'Displayed in the Recurring Program Radar with explicit badge: `Historical Window (Not a confirmed future date)` and typical opening months (e.g., `Jan–Feb`).',
    availableAction:
      'Click `Follow Cycle` and review the recommended preparation checklist.',
    whatHappensToSavedData: 'Program ID added to `followedPrograms`.',
    whetherAlertIsSent: 'Marked for notification only when official dates are announced.',
    whatSystemMustNeverFalselyClaim:
      'Never present a historical pattern as a confirmed official opening or closing date.',
  },
  {
    id: 'ec-07',
    caseNumber: 7,
    scenarioTitle: 'The official external link is broken or unavailable',
    category: 'Link Health & Data Integrity',
    whatUserSees:
      'Student can click `Report Issue → Broken link` in 2 clicks; admins can mark the listing `expired` or update the canonical URL.',
    availableAction:
      'Submit `Broken link` report or inspect organization name to check their main domain.',
    whatHappensToSavedData: 'Saved Tracker item remains in user’s list with updated status.',
    whetherAlertIsSent: 'Report is logged to Admin Governance queue.',
    whatSystemMustNeverFalselyClaim:
      'Never route users to a third-party ad blog as a "fallback" when an official link breaks.',
  },
  {
    id: 'ec-08',
    caseNumber: 8,
    scenarioTitle: 'Official page disagrees with the summarized listing',
    category: 'Link Health & Data Integrity',
    whatUserSees:
      'Every detail drawer includes the governance rule: "Always verify final dates and departmental rules on the official source page before submitting" plus `Report Issue → Wrong deadline / Eligibility mismatch`.',
    availableAction:
      'Flag the discrepancy via `Report Issue` and follow the official source’s rules.',
    whatHappensToSavedData: 'User can update their personal Tracker notes.',
    whetherAlertIsSent: 'Flag appears in Admin Verification console.',
    whatSystemMustNeverFalselyClaim:
      'Never claim MaukaLoop’s summary overrides the official institution or employer notification.',
  },
  {
    id: 'ec-09',
    caseNumber: 9,
    scenarioTitle: 'A duplicate opportunity is submitted or detected',
    category: 'Link Health & Data Integrity',
    whatUserSees:
      'Community submissions enter `pending_review` status first so admins can check canonical URLs and prevent duplicate cards in the public feed.',
    availableAction:
      'Admin approves canonical listing or rejects duplicate in the Verification Registry.',
    whatHappensToSavedData: 'Existing canonical listing’s saved count is preserved.',
    whetherAlertIsSent: 'No duplicate alerts sent to students.',
    whatSystemMustNeverFalselyClaim:
      'Never inflate total opportunity counts by listing the same drive 5 times from different aggregator links.',
  },
  {
    id: 'ec-10',
    caseNumber: 10,
    scenarioTitle: 'A user-submitted listing is under administrative review',
    category: 'Link Health & Data Integrity',
    whatUserSees:
      'Submitter sees toast: "Submitted to verification queue (`pending_review`)." Listing is visible in the Admin Governance table marked `pending_review`, not in the public feed until verified.',
    availableAction:
      'Admin clicks `Publish` after verifying the official URL.',
    whatHappensToSavedData: 'Stored with `status: "pending_review"`.',
    whetherAlertIsSent: 'No public alert until `status` transitions to `published`.',
    whatSystemMustNeverFalselyClaim:
      'Never label an unreviewed user submission as "Verified Official Source".',
  },
  {
    id: 'ec-11',
    caseNumber: 11,
    scenarioTitle: 'User has zero saved opportunities in Tracker',
    category: 'Discovery & Profile States',
    whatUserSees:
      'Actionable empty state in Tracker: "Your personal tracker is empty. Save opportunities from the Radar to track your stage (Saved → Preparing → Applied → Interview) and export deadlines."',
    availableAction:
      '1-click button: `Browse Eligible Opportunities` + ability to export `.ics` of all currently eligible deadlines even before saving.',
    whatHappensToSavedData: 'N/A.',
    whetherAlertIsSent: 'No empty digest emails.',
    whatSystemMustNeverFalselyClaim:
      'Never populate fake "Applied" rows in the user’s personal tracker.',
  },
  {
    id: 'ec-12',
    caseNumber: 12,
    scenarioTitle: 'User has saved many (15+) opportunities in Tracker',
    category: 'Connectivity, Auth & Scale',
    whatUserSees:
      'Stage summary counters at top of Tracker (`Saved`, `Preparing`, `Applied`, `Assessment`, `Interview`, `Offer`) + deadline-sorted rows and upcoming calendar list sorted by days remaining.',
    availableAction:
      'Update stages, add notes, export consolidated `.ics` calendar, or remove completed/withdrawn items.',
    whatHappensToSavedData: 'All items persisted in Firestore / `localStorage`.',
    whetherAlertIsSent: 'Prioritizes items closing within 72 hours.',
    whatSystemMustNeverFalselyClaim:
      'Never drop older saved items silently.',
  },
  {
    id: 'ec-13',
    caseNumber: 13,
    scenarioTitle: 'Slow or intermittent internet connection (Hostel Wi-Fi / Mobile 4G)',
    category: 'Connectivity, Auth & Scale',
    whatUserSees:
      'Immediate rendering from pre-loaded/cached seed catalog and `localStorage` Passport/Tracker state without waiting on heavy images or video assets.',
    availableAction:
      'Filter, inspect eligibility, and manage local Tracker seamlessly; if a Firestore write fails offline, fallback to local state with a clear banner.',
    whatHappensToSavedData: 'Always written to `localStorage` first so edits are not lost on flaky connections.',
    whetherAlertIsSent: 'N/A.',
    whatSystemMustNeverFalselyClaim:
      'Never claim a cloud sync succeeded if the network request failed.',
  },
  {
    id: 'ec-14',
    caseNumber: 14,
    scenarioTitle: 'External alert delivery is not connected or user disabled notifications',
    category: 'Connectivity, Auth & Scale',
    whatUserSees:
      'Digest Frequency selector clearly shows `Paused` when disabled, and `.ics` Calendar Export is provided as an immediate, reliable local alternative for deadline reminders.',
    availableAction:
      'Change frequency anytime or download `.ics` calendar file to native phone/laptop calendar.',
    whatHappensToSavedData: 'Preference saved in profile.',
    whetherAlertIsSent: 'Zero alerts when set to `Paused`.',
    whatSystemMustNeverFalselyClaim:
      'Never claim an SMS or WhatsApp message was delivered when no external messaging gateway is configured.',
  },
  {
    id: 'ec-15',
    caseNumber: 15,
    scenarioTitle: 'User is not signed in (Anonymous Session)',
    category: 'Connectivity, Auth & Scale',
    whatUserSees:
      'Full access to Discovery, Collections, Opportunity Passport, and Tracker (backed by browser `localStorage`), with a clean `Sign in with Google` button in the top bar for cloud sync.',
    availableAction:
      'Use all core features anonymously or sign in with Google to sync across devices.',
    whatHappensToSavedData: 'Persisted in `localStorage` keys (`or_profile_v1`, `or_apps_v1`).',
    whetherAlertIsSent: 'No external alerts for anonymous sessions.',
    whatSystemMustNeverFalselyClaim:
      'Never claim anonymous browser storage will sync to another phone/laptop without signing in.',
  },
  {
    id: 'ec-16',
    caseNumber: 16,
    scenarioTitle: 'User changes their graduation batch, degree, or branch in Passport',
    category: 'Discovery & Profile States',
    whatUserSees:
      'All Opportunity Radar cards and detail drawers immediately re-evaluate their eligibility badge against the new credentials.',
    availableAction:
      'Compare how switching stage/batch changes eligible matches.',
    whatHappensToSavedData:
      'Saved Tracker items are kept intact; their live eligibility label in the calendar view updates to reflect the new profile.',
    whetherAlertIsSent: 'Future recommendations adapt to the new profile.',
    whatSystemMustNeverFalselyClaim:
      'Never erase saved applications when a user edits their profile.',
  },
  {
    id: 'ec-17',
    caseNumber: 17,
    scenarioTitle: 'User reports a suspected scam or fee-charging scheme',
    category: 'Link Health & Data Integrity',
    whatUserSees:
      'Report modal option `Suspicious / Scam` with immediate submission to the Admin Governance queue.',
    availableAction:
      'Submit report and optionally hide the opportunity from their personal feed (`Hide` button on card).',
    whatHappensToSavedData: 'Hidden opportunity ID added to `profile.hiddenOpportunityIds`.',
    whetherAlertIsSent: 'Flagged in Admin Governance console for review and takedown.',
    whatSystemMustNeverFalselyClaim:
      'Never guarantee 100% automated scam immunity; provide transparent source provenance + rapid human/admin takedown.',
  },
  {
    id: 'ec-18',
    caseNumber: 18,
    scenarioTitle: 'Working professional sees too many undergraduate-only opportunities',
    category: 'Discovery & Profile States',
    whatUserSees:
      'When Passport is set to `Early Professional (1-3 yrs)`, undergraduate-only cards are clearly marked `Not eligible based on the listed criteria` and excluded from the `Recommended` lens.',
    availableAction:
      'Activate `Recommended` lens or filter by `Eligibility: Eligible based on your profile`.',
    whatHappensToSavedData: 'Profile preference saved.',
    whetherAlertIsSent: 'Student-only listings excluded from professional digests.',
    whatSystemMustNeverFalselyClaim:
      'Never tag an undergraduate-only summer internship as suitable for a 2-year working professional.',
  },
];
