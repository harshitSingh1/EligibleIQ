export interface MarketGapItem {
  id: string;
  gapNumber: number;
  title: string;
  problemStatement: string;
  whoSuffersMost: string;
  whyIncumbentsUnderServeIt: string;
  howCloseAreKeyCompetitors: {
    unstop: string;
    internAtlas: string;
    upNxtWork: string;
    internshala: string;
  };
  copyabilityVsDefensibility: {
    easyToCopyIn30Days: string;
    defensibleOver12To24Months: string;
  };
  evidenceType: 'Verified Official' | 'Strategic Analysis' | 'Community Feedback';
}

export interface StrategicDirectionEvaluation {
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  name: string;
  summary: string;
  userValueScore: number; // 1-10 strategic estimate
  urgencyOfPainScore: number; // 1-10 strategic estimate
  frequencyOfUse: string;
  differentiationStrength: number; // 1-10 strategic estimate
  defensibility: string;
  engineeringComplexity: 'Low' | 'Medium' | 'High';
  dataAcquisitionDifficulty: 'Low' | 'Medium' | 'High';
  operationalBurden: 'Low' | 'Medium' | 'High';
  monetizationPotential: 'Low' | 'Medium' | 'High';
  verdict: 'Core Pillar (Adopt in MVP)' | 'Secondary Pillar (Adopt in Phase 2)' | 'Defer / Avoid as Standalone';
  rationale: string;
}

export interface NicheSegmentEvaluation {
  id: string;
  segmentName: string;
  tierClassification: 'Primary Wedge (Day 1–90)' | 'Secondary Expansion (Day 90–180)' | 'Deferred Category (Post-180 Days)';
  urgencyScore: number;
  marketSizeInIndia: string;
  willingnessToShareWithPeers: 'Very High' | 'High' | 'Medium' | 'Low';
  sourceVerificationFeasibility: 'High' | 'Medium' | 'Low';
  whyThisPlacement: string;
}

export interface SignatureJourneyStep {
  stepNumber: number;
  phaseTitle: string;
  timeElapsed: string;
  userAction: string;
  systemIntelligenceResponse: string;
  whyCompetitorsFailHere: string;
  presetFilterAction?: {
    degree: string;
    branch: string;
    yearOfStudy: string;
    graduationYear: number;
    gender: string;
    cgpa: number;
    examsCompleted: string[];
  };
}

export interface TrustControlRule {
  id: number;
  controlName: string;
  category: 'Source Provenance' | 'Freshness & Lifecycle' | 'Scam & Fee Protection' | 'Eligibility Honesty';
  mechanism: string;
  uiIndicator: string;
  slaOrThreshold: string;
}

export interface MonetizationOptionEvaluation {
  id: string;
  modelName: string;
  targetPayer: 'Student (B2C)' | 'University / Placement Cell (B2B2C)' | 'Employer / Program Organizer (B2B)' | 'Ad Network';
  trustImpact: 'Positive / Neutral' | 'Moderate Risk' | 'Severe Trust Erosion (Reject)';
  revenuePotential: 'Low' | 'Medium' | 'High';
  stageFit: 'Phase 1 (0–6 Months)' | 'Phase 2 (6–18 Months)' | 'Never Adopt';
  recommendation: string;
}

export interface PrioritizedFeatureItem {
  id: string;
  priority: 'P0' | 'P1' | 'P2' | 'P3';
  priorityLabel: 'P0 — Must-Have for MVP' | 'P1 — Strong Early Differentiator' | 'P2 — Growth & Retention Expansion' | 'P3 — Future / Post-Validation';
  featureTitle: string;
  userProblemSolved: string;
  competitiveRationale: string;
  expectedUserBenefit: string;
  engineeringComplexity: 'Low' | 'Medium' | 'High';
  dataDependency: string;
  ongoingMaintenanceCost: 'Low' | 'Medium' | 'High';
  measurableSuccessMetric: string;
  dependencies: string;
}

export interface ValidationExperiment {
  id: string;
  experimentCode: string;
  title: string;
  hypothesis: string;
  targetParticipants: string;
  method: string;
  timeAndEffortRequired: string;
  primaryMetric: string;
  supportingResultThreshold: string;
  weakeningResultThreshold: string;
  nextProductDecision: string;
}

export interface NinetyDayMetricGroup {
  category: 'Discovery Quality' | 'Trust & Data Integrity' | 'Retention & Habit' | 'Organic Growth';
  metrics: {
    name: string;
    formulaOrDefinition: string;
    day30Target: string;
    day90Target: string;
    whyItMatters: string;
  }[];
}

export const MARKET_GAP_ANALYSIS: MarketGapItem[] = [
  {
    id: 'gap-1',
    gapNumber: 1,
    title: 'Cross-Category Lifecycle Fragmentation',
    problemStatement:
      'A single Indian engineering or science student needs internships in summer, hackathons on weekends, government/IIT research fellowships in winter, and corporate scholarships or open-source stipends (GSoC) annually—yet must monitor 7+ disconnected portals.',
    whoSuffersMost: '1st- to 3rd-year B.Tech, B.Sc, and M.Tech students outside Tier-1 IIT placement bubbles.',
    whyIncumbentsUnderServeIt:
      'Marketplaces organize around who pays them: Internshala monetizes SME internship listings + courses; Unstop monetizes corporate brand competitions; Devfolio monetizes developer ecosystems; government portals only list their own ministry schemes.',
    howCloseAreKeyCompetitors: {
      unstop: 'Closest on competitions + corporate challenges + scholarships, but weak on external IIT/CSIR/ISRO research fellowships and direct non-partnered ATS roles.',
      internAtlas: 'Covers software internships and new-grad roles only; does not cover scholarships, government schemes, or academic research fellowships.',
      upNxtWork: 'Covers off-campus IT drives and internships; minimal coverage of scholarships, research fellowships, or open-source programs.',
      internshala: 'Covers SME internships and fresher jobs; zero coverage of hackathons, government fellowships, or external big-tech diversity cohorts.',
    },
    copyabilityVsDefensibility: {
      easyToCopyIn30Days: 'Adding a "Scholarships" or "Fellowships" category tab in a database.',
      defensibleOver12To24Months: 'Maintaining a normalized 8-category eligibility schema across 150+ fragmented Indian institutional, government PDF, and corporate ATS sources.',
    },
    evidenceType: 'Strategic Analysis',
  },
  {
    id: 'gap-2',
    gapNumber: 2,
    title: 'Multi-Attribute Indian Academic Eligibility Blindness',
    problemStatement:
      'Students waste hours opening 30 listings only to find inside paragraph 6 of a PDF that the opportunity requires "2027 batch only", "B.Tech ECE/EE only", "Minimum 7.5 CGPA", "Women candidates only", or "AICTE-approved institution".',
    whoSuffersMost: '2nd/3rd year undergrads, non-CS branches (ECE, Electrical, Mechanical, Biotech), and GATE/NET qualifiers.',
    whyIncumbentsUnderServeIt:
      'General job boards model "Years of Experience + Location + Skill Keywords"—a schema built for experienced workers, not Indian academic regulations.',
    howCloseAreKeyCompetitors: {
      unstop: 'Has strong domain and graduation year tags for hosted events, but does not parse CGPA, gender cohort, exam score, and AICTE/NIRF rules on external notices.',
      internAtlas: 'Filters by role and intern/new-grad level, not multi-rule Indian academic eligibility.',
      upNxtWork: 'Tags graduation batch (2025/2026/2027), but lacks an interactive rule-by-rule eligibility audit against a user profile.',
      internshala: 'Filters by skill category and stipend, not academic year + CGPA + exam score + gender cohort.',
    },
    copyabilityVsDefensibility: {
      easyToCopyIn30Days: 'Adding a "Graduation Year" dropdown filter.',
      defensibleOver12To24Months: 'Rule-by-rule deterministic evaluation engine coupled with structured extraction of complex Indian institutional eligibility clauses.',
    },
    evidenceType: 'Verified Official',
  },
  {
    id: 'gap-3',
    gapNumber: 3,
    title: 'Trust Deficit, Ghost Listings & Ad-Wall Redirect Loops',
    problemStatement:
      'Students clicking fresher job links from Telegram/Instagram or SEO blogs are routed through 3 ad-heavy intermediate blogs, asked to join 4 WhatsApp groups, or land on a Workday page that closed 19 days ago.',
    whoSuffersMost: 'Final-year students and recent graduates applying to 50+ off-campus drives per month.',
    whyIncumbentsUnderServeIt:
      'Fresher alert blogs monetize via programmatic display impressions (more pageviews = more ad revenue), creating a direct financial disincentive to send users straight to the official URL or delete expired pages.',
    howCloseAreKeyCompetitors: {
      unstop: 'High trust for hosted corporate challenges; self-serve job listings vary in recruiter response rate.',
      internAtlas: 'Strong alignment here—links directly to employer ATS/career pages.',
      upNxtWork: 'Better than legacy blogs, though still relies on ad-supported or manual post updates without public verification SLAs.',
      internshala: 'High platform safety against blatant scams, but forces everything through its closed portal rather than linking out to official tier-1 career sites.',
    },
    copyabilityVsDefensibility: {
      easyToCopyIn30Days: 'Displaying a "Verified" checkmark icon on cards.',
      defensibleOver12To24Months: 'Automated HTTP/DOM link-health checking, public `Last-Verified` timestamps, strict zero-fee policy, and canonical domain provenance.',
    },
    evidenceType: 'Strategic Analysis',
  },
  {
    id: 'gap-4',
    gapNumber: 4,
    title: 'Missed "Preparation Windows" for Annual High-Prestige Programs',
    problemStatement:
      'High-leverage programs like Google STEP, GSoC, Mitacs Globalink, IASc Summer Research Fellowship, Amazon WoW, and Smart India Hackathon open for only 2–4 weeks a year. Discovering them on the day applications open is often too late to prepare proposals or teams.',
    whoSuffersMost: 'Ambitious 1st- and 2nd-year students in Tier-2/Tier-3 colleges without senior alumni mentorship networks.',
    whyIncumbentsUnderServeIt:
      'Every job board models opportunities as binary (Active vs. Expired). Once a deadline passes, the listing disappears until next year.',
    howCloseAreKeyCompetitors: {
      unstop: 'Shows active/upcoming hosted competitions, but does not maintain a structured "60-Day Pre-Application Prep Window" radar for external global fellowships.',
      internAtlas: 'Lists currently open roles only.',
      upNxtWork: 'Lists currently open drives only.',
      internshala: 'Lists active employer postings only.',
    },
    copyabilityVsDefensibility: {
      easyToCopyIn30Days: 'Writing a static blog post listing "Top Fellowships in India".',
      defensibleOver12To24Months: 'Historical multi-year cycle database tracking exact opening/closing windows, past selectee criteria, and automated 30-day "Opening Soon" alerts.',
    },
    evidenceType: 'Strategic Analysis',
  },
  {
    id: 'gap-5',
    gapNumber: 5,
    title: 'Government & National Lab Circular Opacity',
    problemStatement:
      'India’s public institutions (ISRO, DRDO, BARC, CSIR labs, NITI Aayog, RBI, DPIIT, IITs) publish thousands of funded internships and JRF/project positions—locked inside scanned PDFs on fragmented `.gov.in` and `.ac.in` subdomains.',
    whoSuffersMost: 'Core engineering (ECE, EE, Mech, Aero, Civil) and pure science/biotech students whose best opportunities are in national labs and IITs.',
    whyIncumbentsUnderServeIt:
      'Government labs do not pay SaaS recruitment fees or post on startup job boards; scraping and structuring PDF circulars requires specialized ingestion pipelines.',
    howCloseAreKeyCompetitors: {
      unstop: 'Rarely indexes individual CSIR/DRDO/IIT lab PDF notices unless run as a national branded hackathon.',
      internAtlas: 'Focused on private software ATS boards.',
      upNxtWork: 'Focused on private IT off-campus drives.',
      internshala: 'Only captures government bodies that manually register on AICTE/Internshala.',
    },
    copyabilityVsDefensibility: {
      easyToCopyIn30Days: 'Manually copying 10 government links.',
      defensibleOver12To24Months: 'Automated monitoring of 200+ `.gov.in`, `.res.in`, and `.ac.in` recruitment/notice boards with LLM-assisted PDF parsing and human verification.',
    },
    evidenceType: 'Verified Official',
  },
  {
    id: 'gap-6',
    gapNumber: 6,
    title: 'Cross-Portal Application & Deadline Amnesia',
    problemStatement:
      'Because official opportunities live across 20 different websites (Workday, Greenhouse, Unstop, AICTE, IIT portals, Google Forms), students lose track of which opportunities they saved, which require an LoR/SOP, and which close in 48 hours.',
    whoSuffersMost: 'Active students managing 10–25 concurrent applications across internships, fellowships, and hackathons.',
    whyIncumbentsUnderServeIt:
      'Closed marketplaces only track applications submitted inside their own walled garden.',
    howCloseAreKeyCompetitors: {
      unstop: 'Tracks Unstop-hosted registrations only.',
      internAtlas: 'Basic local bookmarks.',
      upNxtWork: 'No cross-portal Kanban tracker.',
      internshala: 'Tracks Internshala-hosted applications only.',
    },
    copyabilityVsDefensibility: {
      easyToCopyIn30Days: 'Building a basic local-storage bookmark button.',
      defensibleOver12To24Months: 'Unified Opportunity Tracker synced with real-time official deadline changes, custom document checklists (SOP/LoR/NOC), and urgency alerts.',
    },
    evidenceType: 'Verified Official',
  },
  {
    id: 'gap-7',
    gapNumber: 7,
    title: 'High-Signal vs. Low-Signal Stipend & Conversion Opacity',
    problemStatement:
      'Students struggle to distinguish genuine stipends and Pre-Placement Interview (PPI/PPO) pipelines from unpaid "certificate-only" marketing internships or pay-to-intern training schemes.',
    whoSuffersMost: 'First-time internship seekers in 1st and 2nd year.',
    whyIncumbentsUnderServeIt:
      'Platforms that monetize training courses or charge per listing have weak incentives to demote low-signal listings.',
    howCloseAreKeyCompetitors: {
      unstop: 'Clearly highlights prize money and PPIs on flagship challenges, but mixes promotional workshops in feed.',
      internAtlas: 'High signal by focusing on established tech companies.',
      upNxtWork: 'Focuses on full-time/internship drives; compensation often marked "As per company standards".',
      internshala: 'Enforces minimum stipend rules for standard internships, but promotes paid trainings heavily.',
    },
    copyabilityVsDefensibility: {
      easyToCopyIn30Days: 'Adding a "Paid / Unpaid" tag.',
      defensibleOver12To24Months: 'Strict anti-pay-to-work governance policy + verified stipend/PPO transparency badges.',
    },
    evidenceType: 'Strategic Analysis',
  },
  {
    id: 'gap-8',
    gapNumber: 8,
    title: 'Actionable Application Readiness (What Do I Need Before Clicking Apply?)',
    problemStatement:
      'Clicking "Apply" on a research fellowship or corporate challenge often surprises the student with a requirement for a 500-word Statement of Purpose, faculty NOC, two references, or GitHub repo link due in 12 hours.',
    whoSuffersMost: 'Students applying to research fellowships, scholarships, and global open-source programs.',
    whyIncumbentsUnderServeIt:
      'Aggregators optimize for outbound click-through rate (CTR), not completed application quality.',
    howCloseAreKeyCompetitors: {
      unstop: 'Shows round details for hosted competitions, not pre-application document checklists for external fellowships.',
      internAtlas: 'Direct redirect to ATS without preparation checklist.',
      upNxtWork: 'Summary text without interactive preparation checklist.',
      internshala: 'Uses standard platform resume + cover letter prompt.',
    },
    copyabilityVsDefensibility: {
      easyToCopyIn30Days: 'Adding a generic "Tips" box.',
      defensibleOver12To24Months: 'Opportunity-specific document & requirement extraction (NOC, LoR, CGPA transcript, GitHub, GATE score) surfaced before the deadline crunch.',
    },
    evidenceType: 'Strategic Analysis',
  },
];

export const COMPETITOR_DIRECT_ANSWERS = {
  howCloseAreInternAtlasUpNxtWorkUnstop: [
    {
      competitor: 'Unstop',
      closenessSummary:
        'Unstop is the closest incumbent in breadth (competitions, hackathons, scholarships, internships, jobs) and has a strong Indian student base. However, Unstop operates as an event-hosting & employer-branding super-app: if an IIT professor, CSIR lab, or global foundation does not manually create an event on Unstop, it is largely absent. Furthermore, Unstop monetizes via courses, mentorship, and promotional campaigns, creating high visual density.',
    },
    {
      competitor: 'InternAtlas',
      closenessSummary:
        'InternAtlas is closely aligned on the "direct-to-official-career-page, zero-spam" philosophy, but is scoped narrowly to software engineering internships and new-grad tech roles. It does not solve cross-category discovery (government research, scholarships, national fellowships) or multi-attribute Indian academic eligibility (branch, CGPA, GATE/NET, gender cohort, college tier).',
    },
    {
      competitor: 'UpNxtWork',
      closenessSummary:
        'UpNxtWork addresses the immediate pain of Indian off-campus fresher drives with batch tags (2025/2026/2027), making it a direct substitute for final-year IT job seekers. However, it functions primarily as a curated off-campus job feed rather than a full-lifecycle eligibility engine, preparation-window radar, and verified government/research intelligence platform.',
    },
  ],
  whatIsEasyToCopyVsDefensible: {
    easyToCopy: [
      'Clean UI cards with Indigo/Teal branding and countdown pills.',
      'Adding static filter dropdowns for Graduation Year or Category.',
      'Posting daily links to off-campus software drives on Telegram/WhatsApp.',
    ],
    defensibleOverTime: [
      'Multi-source ingestion & normalization pipeline covering 200+ non-standard Indian official sources (IIT/NIT SRFP portals, CSIR/DRDO/ISRO circulars, AICTE/NSP schemes, corporate diversity cohorts, and ATS boards).',
      'Deterministic + AI Eligibility Rule Engine that accurately maps complex Indian academic constraints (Degree + Branch + Year + CGPA + Exam Score + Gender + Institution Approval) with transparent rule-by-rule explanations.',
      'Historical "Recurring Cohort Calendar" database that predicts and alerts students 30–60 days before annual fellowships (GSoC, STEP, IASc, Mitacs, SIH) open.',
      'Earned student trust through a strict Zero Pay-to-Apply / Zero EdTech Course Upsell constitution and automated dead-link retirement.',
    ],
  },
  whatWeShouldDeliberatelyAvoidBuilding: [
    'Do NOT build a self-serve SME recruiter marketplace where unverified local agencies post unpaid internships (avoids competing head-on with Internshala’s moderation burden).',
    'Do NOT build an LMS, paid coding bootcamp, or "Placement Guarantee Course" catalog (preserves pure editorial trust and avoids predatory EdTech perception).',
    'Do NOT build a full hackathon hosting & judging engine (partner with or link out to Unstop/Devfolio rather than rebuilding their B2B event infrastructure).',
    'Do NOT build a social feed, student chat forum, or influencer leaderboard (prevents LinkedIn-style engagement bait and keeps utility density high).',
  ],
};

export const STRATEGIC_DIRECTIONS: StrategicDirectionEvaluation[] = [
  {
    code: 'A',
    name: 'Direction A — Unified Student Opportunity Aggregator',
    summary: 'Combine internships, jobs, scholarships, fellowships, hackathons, and government schemes into a single searchable catalog.',
    userValueScore: 8,
    urgencyOfPainScore: 7,
    frequencyOfUse: '2–3x per week',
    differentiationStrength: 6,
    defensibility: 'Low if purely a link directory; Medium-High when combined with official-source verification.',
    engineeringComplexity: 'Medium',
    dataAcquisitionDifficulty: 'Medium',
    operationalBurden: 'Medium',
    monetizationPotential: 'Medium',
    verdict: 'Core Pillar (Adopt in MVP)',
    rationale: 'Table-stakes foundation, but aggregation alone is not enough—must be paired with Directions B, C, and D so it does not feel like another generic job board.',
  },
  {
    code: 'B',
    name: 'Direction B — Eligibility-First Personalized Opportunity Engine',
    summary: 'Students configure their academic passport once (Degree, Branch, Year, Batch, CGPA, Gender, Exams) and see deterministic rule-by-rule eligibility across every listing.',
    userValueScore: 10,
    urgencyOfPainScore: 9,
    frequencyOfUse: 'Every session (core filter lens)',
    differentiationStrength: 9,
    defensibility: 'High — requires structured extraction of nuanced Indian academic eligibility rules.',
    engineeringComplexity: 'Medium',
    dataAcquisitionDifficulty: 'High',
    operationalBurden: 'Medium',
    monetizationPotential: 'High',
    verdict: 'Core Pillar (Adopt in MVP)',
    rationale: 'Our sharpest immediate product wedge. Directly eliminates the #1 student frustration: reading 20 notices only to discover a hidden batch or branch restriction.',
  },
  {
    code: 'C',
    name: 'Direction C — Verified, Scam-Free, Official-Source Opportunity Platform',
    summary: 'Every listing links directly to the canonical official `.gov.in`, `.ac.in`, or corporate ATS URL with a public `Last-Verified` timestamp and zero fee-charging intermediaries.',
    userValueScore: 9,
    urgencyOfPainScore: 9,
    frequencyOfUse: 'Every outbound click',
    differentiationStrength: 8,
    defensibility: 'High — competitors reliant on ad-arbitrage pageviews cannot copy direct 1-click official routing without cannibalizing their ad revenue.',
    engineeringComplexity: 'Medium',
    dataAcquisitionDifficulty: 'Medium',
    operationalBurden: 'Medium',
    monetizationPotential: 'Medium',
    verdict: 'Core Pillar (Adopt in MVP)',
    rationale: 'Establishes immediate brand contrast against spammy fresher blogs and Telegram link-shortener networks.',
  },
  {
    code: 'D',
    name: 'Direction D — Deadline, Alert & Application Workflow Companion',
    summary: 'Personal Opportunity Tracker (Saved → Preparing → Applied → Outcome), document readiness checklists, and 7d/72h/24h closing-soon alerts + annual prep windows.',
    userValueScore: 9,
    urgencyOfPainScore: 8,
    frequencyOfUse: '3–5x per week (habit loop)',
    differentiationStrength: 8,
    defensibility: 'High — creates personal workflow lock-in across external portals that do not talk to each other.',
    engineeringComplexity: 'Low',
    dataAcquisitionDifficulty: 'Low',
    operationalBurden: 'Low',
    monetizationPotential: 'High',
    verdict: 'Core Pillar (Adopt in MVP)',
    rationale: 'Transforms MaukaLoop from a transient "click-and-leave" link directory into a sticky weekly career workspace.',
  },
  {
    code: 'E',
    name: 'Direction E — India-Specific Academic & Public-Sector Opportunity Hub',
    summary: 'Deep specialization in Indian engineering/science realities: GATE/CSIR NET filters, AICTE/NIRF rules, IIT/NIT summer research, and DRDO/ISRO/PSU circulars.',
    userValueScore: 9,
    urgencyOfPainScore: 9,
    frequencyOfUse: 'Weekly / Seasonal peaks',
    differentiationStrength: 10,
    defensibility: 'Very High — US-centric AI tools (Simplify/Jobright) and private-only tech boards (InternAtlas) ignore Indian public/research ecosystems.',
    engineeringComplexity: 'Medium',
    dataAcquisitionDifficulty: 'High',
    operationalBurden: 'Medium',
    monetizationPotential: 'Medium',
    verdict: 'Core Pillar (Adopt in MVP)',
    rationale: 'Provides unique catalog inventory that students cannot find on LinkedIn, Wellfound, or InternAtlas.',
  },
  {
    code: 'F',
    name: 'Direction F — AI Copilot for Discovery, Matching & Application Prep',
    summary: 'Use LLMs to parse unstructured PDF circulars on the back end and generate tailored preparation checklists/SOP outlines on the front end.',
    userValueScore: 8,
    urgencyOfPainScore: 6,
    frequencyOfUse: 'On-demand per high-stakes application',
    differentiationStrength: 7,
    defensibility: 'Medium — generic chatbots are commodity; structured PDF extraction + deterministic rule verification is the real value.',
    engineeringComplexity: 'Medium',
    dataAcquisitionDifficulty: 'Low',
    operationalBurden: 'Low',
    monetizationPotential: 'High',
    verdict: 'Secondary Pillar (Adopt in Phase 2)',
    rationale: 'Use AI invisibly as an ingestion & prep-checklist accelerator (already wired via Gemini API for admin notice extraction), never as a gimmicky chatbot.',
  },
  {
    code: 'G',
    name: 'Direction G — Niche-First Wedge Before Broad Expansion',
    summary: 'Win one high-density, high-word-of-mouth student cohort completely before expanding to all degrees.',
    userValueScore: 9,
    urgencyOfPainScore: 9,
    frequencyOfUse: 'High within target cohort',
    differentiationStrength: 9,
    defensibility: 'High — dense relevance in one cohort beats shallow coverage across 50 degrees.',
    engineeringComplexity: 'Low',
    dataAcquisitionDifficulty: 'Low',
    operationalBurden: 'Low',
    monetizationPotential: 'Medium',
    verdict: 'Core Pillar (Adopt in MVP)',
    rationale: 'Essential go-to-market discipline so early catalog curation achieves 95%+ relevance for our initial users.',
  },
];

export const NICHE_STRATEGY_RECOMMENDATION = {
  synthesisStatement:
    'MaukaLoop combines Directions B + C + D + E through a Niche-First Wedge (Direction G): an Eligibility-First, Official-Source Verified Opportunity Intelligence Platform purpose-built for Indian STEM & Engineering students.',
  segments: [
    {
      id: 'niche-primary',
      segmentName: '1st–4th Year B.Tech / B.E. (CSE, IT, ECE, EE, Mechanical) & Dual-Degree Students in Tier-2 / Tier-3 Indian Colleges',
      tierClassification: 'Primary Wedge (Day 1–90)' as const,
      urgencyScore: 10,
      marketSizeInIndia: '~4.2 Million enrolled engineering students across 3,500+ AICTE institutions',
      willingnessToShareWithPeers: 'Very High' as const,
      sourceVerificationFeasibility: 'High' as const,
      whyThisPlacement:
        'Highest acute pain: Tier-2/3 placement cells bring limited product companies, forcing students to hunt off-campus drives, corporate diversity cohorts (STEP/WoW/GWC), IIT/ISRO summer research fellowships, and open-source stipends (GSoC) on their own. Strongest WhatsApp/hostel word-of-mouth velocity.',
    },
    {
      id: 'niche-secondary',
      segmentName: 'Recent STEM Graduates (0–2 Years Experience), MCA/M.Tech Students, & GATE / CSIR-NET Qualifiers',
      tierClassification: 'Secondary Expansion (Day 90–180)' as const,
      urgencyScore: 9,
      marketSizeInIndia: '~1.8 Million annual STEM graduates & competitive exam qualifiers',
      willingnessToShareWithPeers: 'High' as const,
      sourceVerificationFeasibility: 'High' as const,
      whyThisPlacement:
        'Shares 70% of the same employer and national lab sources (DRDO, ISRO, BARC, PSUs, off-campus SDE-1 drives) while leveraging our exam-score filter (GATE/NET/NQT) that mainstream job boards lack.',
    },
    {
      id: 'niche-deferred',
      segmentName: 'Non-STEM Freelance Gigs, Blue-Collar/Frontline Jobs, High-School Olympiads, & Experienced (>3 Years) Corporate Hiring',
      tierClassification: 'Deferred Category (Post-180 Days)' as const,
      urgencyScore: 4,
      marketSizeInIndia: 'Large but well-served by Apna, WorkIndia, Naukri, and LinkedIn',
      willingnessToShareWithPeers: 'Low' as const,
      sourceVerificationFeasibility: 'Low' as const,
      whyThisPlacement:
        'Attempting to index experienced corporate jobs or informal gigs dilutes our academic eligibility schema and pits us against Naukri/LinkedIn where we have no structural advantage.',
    },
  ],
};

export const SIGNATURE_PRODUCT_EXPERIENCE: SignatureJourneyStep[] = [
  {
    stepNumber: 1,
    phaseTitle: 'Zero-Wall Entry & 20-Second Opportunity Passport Setup',
    timeElapsed: '0:00 – 0:20',
    userAction:
      'A 2nd-year B.Tech CSE student from a Tier-2 college lands on MaukaLoop. Without hitting a mandatory signup wall, they click "2nd-Year B.Tech CSE Preset" (or toggle Degree: B.Tech, Branch: CSE, Year: 2nd Year, Batch: 2028, CGPA: 8.4).',
    systemIntelligenceResponse:
      'The feed instantaneously re-ranks: final-year-only full-time jobs and MBA case studies are filtered out or flagged "Not Eligible (Requires 2026 Batch)". Top matches surface immediately with a `100% Eligible` emerald indicator.',
    whyCompetitorsFailHere:
      'LinkedIn and Naukri show 2–5 year experienced SDE roles under "Entry Level"; Freshersworld buries batch rules inside 800-word ad-heavy articles.',
    presetFilterAction: {
      degree: 'B.Tech',
      branch: 'CSE',
      yearOfStudy: '2nd Year',
      graduationYear: 2028,
      gender: 'All',
      cgpa: 8.4,
      examsCompleted: ['JEE Main / Advanced'],
    },
  },
  {
    stepNumber: 2,
    phaseTitle: 'Cross-Category Discovery in One Unified View',
    timeElapsed: '0:20 – 1:15',
    userAction:
      'The student scans their top 4 matches on a single screen—without switching tabs between job boards, scholarship blogs, and government portals.',
    systemIntelligenceResponse:
      'In one unified list, the student discovers: (1) Google STEP Internship (Corporate Student Program), (2) Indian Academy of Sciences Summer Research Fellowship (Academic Research), (3) Google Summer of Code (Open-Source Stipend in Prep Window), and (4) AICTE/Digital India Internship (Government Portal).',
    whyCompetitorsFailHere:
      'InternAtlas only shows tech internships; Internshala only shows SMEs registered on its portal; AICTE only shows government roles.',
  },
  {
    stepNumber: 3,
    phaseTitle: 'Rule-by-Rule Eligibility Inspection & Source Provenance',
    timeElapsed: '1:15 – 2:00',
    userAction:
      'The student clicks the IASc Summer Research Fellowship card to open the Intelligence Drawer.',
    systemIntelligenceResponse:
      'The drawer displays a 5-point deterministic Eligibility Audit (`Degree: B.Tech Pass`, `Year: 2nd Year Pass`, `CGPA: 8.4 >= 8.0 Pass`), exact required documents (`1 Faculty Recommendation Letter`, `150-word Research Writeup`), the `Verified Official Source` badge (`webjapps.ias.ac.in`), and `Last Verified: 2026-10-29`.',
    whyCompetitorsFailHere:
      'Other aggregators only provide an outbound link, forcing the student to hunt through PDF appendices to discover the faculty recommendation requirement.',
  },
  {
    stepNumber: 4,
    phaseTitle: '1-Click Pipeline Save & Deadline Urgency Protection',
    timeElapsed: '2:00 – 2:30',
    userAction:
      'Because the IASc application requires a faculty recommendation letter, the student clicks "Save to Tracker" (Stage: Preparing) and clicks "Official Source" to open the canonical portal.',
    systemIntelligenceResponse:
      'The opportunity is added to their personal Kanban pipeline with automatic 7-day and 48-hour closing reminders, ensuring they request their professor’s letter before the deadline closes.',
    whyCompetitorsFailHere:
      'Telegram channels and job blogs have zero state memory once the user clicks the link.',
  },
];

export const TRUST_AND_DATA_QUALITY_SYSTEM: TrustControlRule[] = [
  {
    id: 1,
    controlName: 'Canonical Domain Whitelist & Provenance Classification',
    category: 'Source Provenance',
    mechanism: 'Every opportunity URL is parsed and classified into Tier-1 Official (`.gov.in`, `.nic.in`, `.ac.in`, `.edu`, verified employer ATS domains like `myworkdayjobs.com`, `greenhouse.io`, `lever.co`) vs. Tier-2 Partner Platforms.',
    uiIndicator: 'Teal `Verified Official` badge + visible root domain hostname next to the Apply button.',
    slaOrThreshold: '100% of published opportunities must resolve to an official or verified organizer domain.',
  },
  {
    id: 2,
    controlName: 'Zero Intermediary Ad-Wall / Link-Shortener Policy',
    category: 'Source Provenance',
    mechanism: 'Ingestion validation rejects `bit.ly`, `linktr.ee`, Telegram redirect gates, and third-party fresher blog URLs. Outbound links must point to the primary notice or application form.',
    uiIndicator: 'Direct outbound link preview showing exact target domain.',
    slaOrThreshold: '0 intermediary ad-blog redirects permitted.',
  },
  {
    id: 3,
    controlName: 'Strict Anti-Pay-to-Apply & Anti-Training-Scam Filter',
    category: 'Scam & Fee Protection',
    mechanism: 'Automated keyword + moderation rejection of any "internship" that charges students a registration fee, security deposit, or mandatory paid training certificate fee.',
    uiIndicator: '`Zero Application Fee Verified` assurance in drawer.',
    slaOrThreshold: 'Immediate takedown (<2 hours) if any hidden fee is reported by users.',
  },
  {
    id: 4,
    controlName: 'Public "Last-Verified" Timestamp on Every Record',
    category: 'Freshness & Lifecycle',
    mechanism: 'Stores `lastVerifiedAt` ISO date whenever an admin or automated link-health worker confirms the official page is still accepting applications.',
    uiIndicator: 'Monospace `Verified YYYY-MM-DD` metadata on every card and detail drawer.',
    slaOrThreshold: 'Re-verification every 72 hours for rolling tech drives; every 7 days for fixed-deadline fellowships.',
  },
  {
    id: 5,
    controlName: 'Automated Deadline Auto-Expiration & Archive State',
    category: 'Freshness & Lifecycle',
    mechanism: 'Opportunities past their `deadline` timestamp automatically transition from `Active` to `Closed / Cycle Complete` and are hidden from default active feeds unless the user toggles historical view.',
    uiIndicator: 'Slate `Closed` badge; apply CTA disabled or switched to "Track Next Annual Cycle".',
    slaOrThreshold: 'Real-time state transition at deadline timestamp.',
  },
  {
    id: 6,
    controlName: 'Rolling-Drive Stale Decay Rule (14-Day Cap)',
    category: 'Freshness & Lifecycle',
    mechanism: 'Corporate ATS postings without an explicit closing date ("Rolling") are automatically flagged for re-check after 14 days so ghost jobs do not linger for months.',
    uiIndicator: '`Rolling · Checked <48h ago` indicator.',
    slaOrThreshold: 'Auto-demote rolling listings if HTTP check fails or ATS returns 404/closed text.',
  },
  {
    id: 7,
    controlName: 'Canonical Hash Deduplication Engine',
    category: 'Freshness & Lifecycle',
    mechanism: 'Normalizes `(organizationSlug + canonicalUrlPath + roleTitle + targetBatch)` so an off-campus drive shared across 10 sources creates only 1 canonical MaukaLoop record.',
    uiIndicator: 'Single canonical listing card.',
    slaOrThreshold: '<1% duplicate rate across active catalog.',
  },
  {
    id: 8,
    controlName: 'Deterministic Rule vs. AI Inference Separation',
    category: 'Eligibility Honesty',
    mechanism: 'Hard eligibility rules (Degree, Year, Gender, CGPA, Exam) are evaluated via deterministic code; AI is used only to extract fields from unstructured notices with a visible confidence score.',
    uiIndicator: '`Confidence Score: 96–99%` + explicit `Eligible / Check Criteria / Not Eligible` status.',
    slaOrThreshold: 'Any AI-extracted notice with <85% confidence is held in Admin Review Queue before publication.',
  },
  {
    id: 9,
    controlName: 'Ambiguous Criteria "Check Criteria" Fallback',
    category: 'Eligibility Honesty',
    mechanism: 'When an official circular does not explicitly specify a CGPA cutoff or branch restriction, the system displays `Check Criteria` (Amber) rather than falsely claiming 100% eligibility or hiding the opportunity.',
    uiIndicator: 'Amber `Check Criteria` indicator with exact note on which attribute requires manual check.',
    slaOrThreshold: 'Zero false-negative hiding on unspecified attributes.',
  },
  {
    id: 10,
    controlName: '1-Click Student "Report Expired / Scam / Wrong Eligibility" Loop',
    category: 'Scam & Fee Protection',
    mechanism: 'Every opportunity drawer includes a 1-click report action (`Link Closed`, `Asking for Money`, `Eligibility Mismatch`). 3 independent student flags automatically place a warning banner pending admin review.',
    uiIndicator: 'Community verification counter & report action in drawer.',
    slaOrThreshold: 'Auto-flag at 3 reports; admin resolution within 24 hours.',
  },
];

export const MONETIZATION_EVALUATION: MonetizationOptionEvaluation[] = [
  {
    id: 'mon-1',
    modelName: 'Core Discovery & Official Links (100% Free Forever)',
    targetPayer: 'Student (B2C)',
    trustImpact: 'Positive / Neutral',
    revenuePotential: 'Low',
    stageFit: 'Phase 1 (0–6 Months)',
    recommendation:
      'Mandatory foundation. Never paywall official government, scholarship, or corporate application links. Charging students to see public links destroys word-of-mouth and violates our brand constitution.',
  },
  {
    id: 'mon-2',
    modelName: 'MaukaLoop Pro — Student Workflow & Urgency Convenience (₹99–₹149/month or ₹799/year)',
    targetPayer: 'Student (B2C)',
    trustImpact: 'Positive / Neutral',
    revenuePotential: 'Medium',
    stageFit: 'Phase 2 (6–18 Months)',
    recommendation:
      'Recommended B2C monetization once 25,000+ active students are retained. Monetize workflow convenience: instant WhatsApp/SMS closing-soon alerts, unlimited calendar sync (`.ics`), multi-resume version tracking, and 60-day early prep-window alerts.',
  },
  {
    id: 'mon-3',
    modelName: 'College Placement Cell & Autonomous Institute Radar SaaS (B2B2C)',
    targetPayer: 'University / Placement Cell (B2B2C)',
    trustImpact: 'Positive / Neutral',
    revenuePotential: 'High',
    stageFit: 'Phase 2 (6–18 Months)',
    recommendation:
      'Strongest institutional revenue stream in India. Tier-2/Tier-3 Training & Placement Offices (TPOs) pay an annual license to give all 2,000+ students a branded Opportunity Passport dashboard and track how many students apply to AICTE, GATE, research, and off-campus drives for NAAC/NIRF accreditation reporting.',
  },
  {
    id: 'mon-4',
    modelName: 'Verified Employer & Fellowship Program Spotlight (Clearly Labeled)',
    targetPayer: 'Employer / Program Organizer (B2B)',
    trustImpact: 'Positive / Neutral',
    revenuePotential: 'High',
    stageFit: 'Phase 2 (6–18 Months)',
    recommendation:
      'Allow verified employers, universities, and foundations to sponsor eligible-cohort distribution (e.g., reaching 50,000 verified 3rd-year CSE/ECE students with >8.0 CGPA), strictly gated by our zero-fee verification policy.',
  },
  {
    id: 'mon-5',
    modelName: 'Programmatic Display Ads (AdSense) or Paid EdTech Course Upsells',
    targetPayer: 'Ad Network',
    trustImpact: 'Severe Trust Erosion (Reject)',
    revenuePotential: 'Medium',
    stageFit: 'Never Adopt',
    recommendation:
      'Explicitly REJECT. Display ads make the product look like legacy spam blogs (FreshersNow), and selling ₹30,000 "Placement Guarantee Courses" creates a conflict of interest where the platform profits when students fail to find free opportunities.',
  },
];

export const PRIORITIZED_ROADMAP_FEATURES: PrioritizedFeatureItem[] = [
  {
    id: 'p0-1',
    priority: 'P0',
    priorityLabel: 'P0 — Must-Have for MVP',
    featureTitle: '8-Category Normalized Opportunity Radar & Direct Official Routing',
    userProblemSolved: 'Eliminates checking 7 separate websites and navigating through ad-blog redirect chains.',
    competitiveRationale: 'Matches Unstop’s breadth while preserving InternAtlas’s clean direct-to-official-source linking.',
    expectedUserBenefit: 'Find internships, fresher jobs, scholarships, fellowships, hackathons, and govt programs in <30 seconds.',
    engineeringComplexity: 'Medium',
    dataDependency: 'Curated seed + Firestore `opportunities` collection with canonical URL validation.',
    ongoingMaintenanceCost: 'Medium',
    measurableSuccessMetric: 'Outbound official-source CTR >= 35% of detail drawer views.',
    dependencies: 'Core Firestore schema & verification governance rules.',
  },
  {
    id: 'p0-2',
    priority: 'P0',
    priorityLabel: 'P0 — Must-Have for MVP',
    featureTitle: 'Opportunity Passport & Deterministic Rule-by-Rule Eligibility Engine',
    userProblemSolved: 'Stops students from reading long PDFs only to discover they are ineligible by batch, branch, or CGPA.',
    competitiveRationale: 'Direct differentiator over InternAtlas, UpNxtWork, Opportunity Desk, and LinkedIn.',
    expectedUserBenefit: 'Instant `Eligible` / `Check Criteria` / `Not Eligible` badge with transparent rule breakdown on every card.',
    engineeringComplexity: 'Medium',
    dataDependency: 'Structured `eligibility` object on each opportunity record + user Passport state.',
    ongoingMaintenanceCost: 'Low',
    measurableSuccessMetric: '>= 60% of visitors configure or test an Opportunity Passport filter within their first session.',
    dependencies: 'Opportunity Passport state + deterministic matching utility.',
  },
  {
    id: 'p0-3',
    priority: 'P0',
    priorityLabel: 'P0 — Must-Have for MVP',
    featureTitle: 'Cross-Portal Personal Application Tracker & Urgency Countdown',
    userProblemSolved: 'Prevents missed deadlines after discovering an opportunity that requires an SOP, LoR, or team.',
    competitiveRationale: 'Tracks external opportunities across `.gov.in`, `.ac.in`, and ATS boards—unlike closed trackers on Internshala/Unstop.',
    expectedUserBenefit: 'Manage Saved → Preparing → Applied → Interview → Outcome in one workspace.',
    engineeringComplexity: 'Low',
    dataDependency: 'Firestore `user_opportunities` collection + local persistence fallback.',
    ongoingMaintenanceCost: 'Low',
    measurableSuccessMetric: '>= 25% of engaged users save at least 3 opportunities to their tracker.',
    dependencies: 'Firebase Auth + Firestore security rules.',
  },
  {
    id: 'p0-4',
    priority: 'P0',
    priorityLabel: 'P0 — Must-Have for MVP',
    featureTitle: 'AI Notice / Circular Structured Extractor & Admin Verification Queue',
    userProblemSolved: 'Accelerates turning unstructured government/IIT circulars into structured eligibility records.',
    competitiveRationale: 'Enables fast indexing of national lab and institutional notices that competitors ignore.',
    expectedUserBenefit: 'High-accuracy deadlines, stipend figures, and required document checklists verified with timestamps.',
    engineeringComplexity: 'Medium',
    dataDependency: 'Server-side Gemini API (`/api/extract-opportunity`) + Admin Moderation workspace.',
    ongoingMaintenanceCost: 'Low',
    measurableSuccessMetric: 'Admin time to structure and verify a new circular reduced from 8 minutes to <60 seconds.',
    dependencies: 'Server-side Gemini API route + Admin RBAC.',
  },
  {
    id: 'p1-1',
    priority: 'P1',
    priorityLabel: 'P1 — Strong Early Differentiator',
    featureTitle: 'Annual Cohort "Preparation Window" Radar (60-Day Pre-Open Alerts)',
    userProblemSolved: 'Students discover GSoC, Google STEP, IASc SRFP, or Mitacs too late to prepare proposals or faculty LoRs.',
    competitiveRationale: 'No competitor models the pre-application preparation lifecycle for recurring student programs.',
    expectedUserBenefit: 'See which prestigious cohorts open in the next 30–60 days with exact prep checklists.',
    engineeringComplexity: 'Low',
    dataDependency: 'Historical opening/closing cycle metadata on recurring fellowships and corporate programs.',
    ongoingMaintenanceCost: 'Low',
    measurableSuccessMetric: 'Bookmark rate on "Prep Window" opportunities >= 20%.',
    dependencies: 'Lifecycle status taxonomy (`Active`, `Prep Window`, `Closing Soon`).',
  },
  {
    id: 'p1-2',
    priority: 'P1',
    priorityLabel: 'P1 — Strong Early Differentiator',
    featureTitle: 'Competitive Exam Qualification Filter (GATE, CSIR NET, JEE, NQT)',
    userProblemSolved: 'Exam qualifiers have no single place to filter PSU, DRDO/ISRO, AICTE PG scholarship, and JRF roles by exam.',
    competitiveRationale: 'Bridges the gap between Sarkari job blogs and modern tech opportunity platforms.',
    expectedUserBenefit: '1-click filtering for opportunities that unlock with GATE, CSIR NET, or national exam scores.',
    engineeringComplexity: 'Low',
    dataDependency: '`requiredExams` array in opportunity eligibility schema.',
    ongoingMaintenanceCost: 'Low',
    measurableSuccessMetric: 'Filter adoption among 3rd/4th-year and PG users >= 18%.',
    dependencies: 'Opportunity Passport exam selector.',
  },
  {
    id: 'p1-3',
    priority: 'P1',
    priorityLabel: 'P1 — Strong Early Differentiator',
    featureTitle: 'Community Broken-Link & Scam Flagging Loop',
    userProblemSolved: 'Rolling off-campus drives can close unannounced on employer ATS portals within hours.',
    competitiveRationale: 'Crowdsources link freshness across thousands of students to maintain industry-leading trust.',
    expectedUserBenefit: 'Immediate warning banner when peers report a closed form or hidden fee.',
    engineeringComplexity: 'Low',
    dataDependency: 'User report counter + Admin moderation queue.',
    ongoingMaintenanceCost: 'Low',
    measurableSuccessMetric: 'Median time from link closure to platform status update < 6 hours.',
    dependencies: 'Detail drawer report action.',
  },
  {
    id: 'p2-1',
    priority: 'P2',
    priorityLabel: 'P2 — Growth & Retention Expansion',
    featureTitle: 'Shareable Cohort Eligibility Packs (WhatsApp / Hostel Group Cards)',
    userProblemSolved: 'Class representatives and coding club leads manually type out opportunity lists for college WhatsApp groups.',
    competitiveRationale: 'Turns organic Indian college WhatsApp sharing into a structured acquisition loop.',
    expectedUserBenefit: '1-click export of a clean, verified "Eligible for 2027 CSE Batch" digest link.',
    engineeringComplexity: 'Low',
    dataDependency: 'URL query parameter state encoding for Passport presets.',
    ongoingMaintenanceCost: 'Low',
    measurableSuccessMetric: 'Viral referral share rate >= 12% of weekly active users.',
    dependencies: 'Curated Collections & URL filter state.',
  },
  {
    id: 'p2-2',
    priority: 'P2',
    priorityLabel: 'P2 — Growth & Retention Expansion',
    featureTitle: 'Automated HTTP/DOM Link-Health & ATS Status Crawler',
    userProblemSolved: 'Manual re-verification does not scale past 1,000 concurrent active opportunities.',
    competitiveRationale: 'Creates an operational moat of verified freshness timestamps.',
    expectedUserBenefit: 'Zero dead links on Greenhouse, Lever, Workday, and `.gov.in` pages.',
    engineeringComplexity: 'High',
    dataDependency: 'Scheduled background worker checking HTTP status and closed-job DOM signatures.',
    ongoingMaintenanceCost: 'Medium',
    measurableSuccessMetric: '< 2% dead-link encounter rate across all user outbound clicks.',
    dependencies: 'Server cron / worker pipeline.',
  },
  {
    id: 'p3-1',
    priority: 'P3',
    priorityLabel: 'P3 — Future / Post-Validation',
    featureTitle: 'College Training & Placement Cell (TPO) Institutional Dashboard',
    userProblemSolved: 'Tier-2/3 placement officers lack visibility into off-campus fellowships, AICTE internships, and student participation.',
    competitiveRationale: 'Unlocks B2B2C institutional SaaS revenue without charging students for core access.',
    expectedUserBenefit: 'Colleges distribute verified opportunities to entire batches and export NAAC/NIRF internship reports.',
    engineeringComplexity: 'High',
    dataDependency: 'Multi-tenant college organization schema + institutional email verification.',
    ongoingMaintenanceCost: 'Medium',
    measurableSuccessMetric: '10 pilot engineering colleges onboarded post-MVP validation.',
    dependencies: 'Validated student retention & 5,000+ WAU.',
  },
];

export const VALIDATION_EXPERIMENTS: ValidationExperiment[] = [
  {
    id: 'exp-1',
    experimentCode: 'EXP-01',
    title: 'Eligibility-First vs. Generic Feed A/B Task Test',
    hypothesis:
      'Students using the Opportunity Passport eligibility lens will find 3 relevant, 100%-eligible opportunities in under 90 seconds—at least 2.5x faster than browsing a chronological feed.',
    targetParticipants: '30 Indian B.Tech students (10 from 2nd year, 10 from 3rd year, 10 from 4th year across CSE, ECE, and Mech).',
    method: 'Moderated 10-minute screen-share usability test: ask participants to identify 3 opportunities they can legitimately apply to today.',
    timeAndEffortRequired: '3 days · Low engineering effort (uses live MaukaLoop MVP).',
    primaryMetric: 'Time-to-3-Valid-Saves (seconds) and False-Eligibility Rate (% of saved items where student missed a disqualifying rule).',
    supportingResultThreshold: 'Median time < 90 seconds and False-Eligibility Rate < 5% (vs. >25% on control feed).',
    weakeningResultThreshold: 'Students ignore the Passport bar and scroll chronologically, or take >3 minutes to configure their profile.',
    nextProductDecision: 'If supported, make the 1-click Cohort Preset bar the permanent top hero interaction.',
  },
  {
    id: 'exp-2',
    experimentCode: 'EXP-02',
    title: 'Cross-Category Discovery Lift (Jobs-Only vs. Multi-Category)',
    hypothesis:
      'At least 40% of students who visit MaukaLoop looking for "Tech Internships" will also save a Research Fellowship, Government Internship, or Scholarship when surfaced with a 100% Eligible badge.',
    targetParticipants: '200 initial student visitors from engineering college coding clubs.',
    method: 'Track category distribution of saved/bookmarked items per user session.',
    timeAndEffortRequired: '7 days · Zero extra code (analytics on existing Save actions).',
    primaryMetric: 'Cross-Category Save Rate (% of users saving >=2 distinct opportunity types in one session).',
    supportingResultThreshold: '>= 35% of active savers bookmark at least one non-job/non-standard-internship opportunity (Fellowship, Govt, Scholarship, Open Source).',
    weakeningResultThreshold: '< 15% of users interact with non-job categories.',
    nextProductDecision: 'If <15%, tighten default feed to Internships + Corporate Programs + Fellowships and move Scholarships to a secondary tab.',
  },
  {
    id: 'exp-3',
    experimentCode: 'EXP-03',
    title: 'Official-Source Provenance Trust & Outbound CTR Test',
    hypothesis:
      'Displaying the canonical root domain (`.gov.in`, `.ac.in`, employer ATS) and `Last-Verified` date increases outbound application confidence and click-through compared to generic "Apply Now" buttons.',
    targetParticipants: '150 student sessions across Tier-2/Tier-3 engineering colleges.',
    method: 'Measure drawer-to-official-source click-through rate and post-session 1-question trust rating (1–5 scale).',
    timeAndEffortRequired: '5 days · Low effort.',
    primaryMetric: 'Drawer-to-Official-URL CTR (%) and Self-Reported Trust Score.',
    supportingResultThreshold: 'Drawer CTR >= 40% and mean Trust Score >= 4.4 / 5.0.',
    weakeningResultThreshold: 'Users express confusion about why applications open on external sites instead of 1-click in-app apply.',
    nextProductDecision: 'If users expect 1-click apply, add a clear tooltip: "Direct Official Portal — Zero Middlemen, Zero Spam" next to outbound CTA.',
  },
  {
    id: 'exp-4',
    experimentCode: 'EXP-04',
    title: '"Prep Window" Recurring Fellowship Demand Test',
    hypothesis:
      '1st- and 2nd-year students will actively save and request reminders for prestigious annual programs (GSoC, STEP, IASc SRFP, Mitacs) 30–60 days before applications open.',
    targetParticipants: '100 1st- and 2nd-year B.Tech students.',
    method: 'Measure save/tracker additions on opportunities tagged `Prep Window` vs. currently open listings.',
    timeAndEffortRequired: '7 days · Low effort.',
    primaryMetric: 'Save Rate on `Prep Window` cards (%).',
    supportingResultThreshold: '>= 22% of 1st/2nd-year users save at least 1 `Prep Window` program to their tracker.',
    weakeningResultThreshold: '< 8% interaction with `Prep Window` listings.',
    nextProductDecision: 'If supported, expand historical cycle database to top 50 annual global & Indian student programs.',
  },
  {
    id: 'exp-5',
    experimentCode: 'EXP-05',
    title: 'WhatsApp / Hostel Group Cohort Digest Virality Test',
    hypothesis:
      'Class representatives (CRs) and coding club leads will voluntarily forward a verified weekly "Eligible for 2027/2028 B.Tech Batch" digest link to their college WhatsApp groups if it contains zero ads and direct official links.',
    targetParticipants: '15 college coding club leads / CRs across 10 engineering colleges.',
    method: 'Provide a clean cohort-filtered digest view and measure inbound referral clicks per shared link over 2 weeks.',
    timeAndEffortRequired: '14 days · Low effort.',
    primaryMetric: 'Unique Student Visits per Shared Club Link and K-factor.',
    supportingResultThreshold: '>= 25 unique student visits per shared club link with >= 30% returning in Week 2.',
    weakeningResultThreshold: '< 5 clicks per shared link (students prefer reading raw text inside WhatsApp without clicking out).',
    nextProductDecision: 'If students prefer reading inside WhatsApp, format shares as full structured text summaries with deep links per item.',
  },
  {
    id: 'exp-6',
    experimentCode: 'EXP-06',
    title: 'AI Circular Extraction Accuracy & Admin Speed Benchmark',
    hypothesis:
      'Our Gemini-powered Notice Extractor can parse raw government/IIT internship circulars into structured eligibility JSON with >=90% field accuracy in under 45 seconds of human review.',
    targetParticipants: '50 real PDF/text circulars from AICTE, IITs, DRDO, CSIR, and corporate hiring pages.',
    method: 'Run 50 notices through the Admin AI Extractor and audit field-level accuracy (Deadline, Degree, Branch, Year, Stipend, Official URL).',
    timeAndEffortRequired: '2 days · Internal benchmark.',
    primaryMetric: 'Field-Level Extraction Accuracy (%) and Median Admin Review Time (seconds).',
    supportingResultThreshold: '>= 92% accuracy on hard eligibility fields and < 60 seconds human verification per listing.',
    weakeningResultThreshold: 'Frequent hallucination of CGPA or graduation year cutoffs when notices use ambiguous phrasing.',
    nextProductDecision: 'Enforce strict schema rule: if a field is not explicitly stated in the source text, default to `Check Criteria` rather than guessing.',
  },
  {
    id: 'exp-7',
    experimentCode: 'EXP-07',
    title: 'Return Retention via 72-Hour Closing-Soon Tracker Alerts',
    hypothesis:
      'Students who save >=3 opportunities to the Opportunity Tracker will return to update their status from `Saved/Preparing` to `Applied` at 2x the rate of users who only browse.',
    targetParticipants: 'First 300 registered users with saved tracker items.',
    method: 'Cohort comparison of Day-7 and Day-14 return sessions between Tracker users vs. Browse-only users.',
    timeAndEffortRequired: '14 days · Cohort analytics.',
    primaryMetric: 'D7 / D14 Return Rate (%) and `Saved → Applied` Conversion Rate.',
    supportingResultThreshold: 'D7 return rate >= 35% for Tracker users and >= 30% of saved items moved to `Applied`.',
    weakeningResultThreshold: 'Users save items once and never return to update status.',
    nextProductDecision: 'If supported, introduce automated 72h closing-soon email/WhatsApp reminders.',
  },
];

export const NINETY_DAY_METRICS_FRAMEWORK: NinetyDayMetricGroup[] = [
  {
    category: 'Discovery Quality',
    metrics: [
      {
        name: 'Passport Configuration Rate',
        formulaOrDefinition: '% of unique sessions that configure or apply an Opportunity Passport eligibility profile',
        day30Target: '45%',
        day90Target: '65%',
        whyItMatters: 'Proves students value deterministic eligibility filtering over generic browsing.',
      },
      {
        name: 'Time-to-First-Eligible-Save',
        formulaOrDefinition: 'Median seconds from landing to saving or clicking an eligible official opportunity',
        day30Target: '< 75s',
        day90Target: '< 45s',
        whyItMatters: 'Measures signal density and reduction of search friction.',
      },
      {
        name: 'Cross-Category Discovery Ratio',
        formulaOrDefinition: '% of active users engaging with >=2 opportunity categories (e.g., Internship + Fellowship)',
        day30Target: '30%',
        day90Target: '48%',
        whyItMatters: 'Validates the unified multi-category thesis beyond single-vertical job boards.',
      },
    ],
  },
  {
    category: 'Trust & Data Integrity',
    metrics: [
      {
        name: 'Verified Official Link Health Rate',
        formulaOrDefinition: '% of active listings whose canonical URL resolves to a live, open official application page',
        day30Target: '97.0%',
        day90Target: '99.2%',
        whyItMatters: 'Core brand promise; dead links immediately erode student trust.',
      },
      {
        name: 'Eligibility Rule Precision',
        formulaOrDefinition: '100% minus (% of listings flagged by users for inaccurate batch/branch/CGPA rules)',
        day30Target: '95.0%',
        day90Target: '98.5%',
        whyItMatters: 'Ensures the `100% Eligible` badge remains authoritative.',
      },
      {
        name: 'Zero-Fee / Zero-Scam Compliance',
        formulaOrDefinition: 'Number of pay-to-apply or training-scam listings surviving >2 hours on platform',
        day30Target: '0',
        day90Target: '0',
        whyItMatters: 'Non-negotiable constitutional trust guardrail.',
      },
    ],
  },
  {
    category: 'Retention & Habit',
    metrics: [
      {
        name: 'Weekly Active Tracker Users (WATU)',
        formulaOrDefinition: '% of registered users who save, update stage, or check deadlines weekly',
        day30Target: '28%',
        day90Target: '42%',
        whyItMatters: 'Demonstrates transition from a one-off link directory to a recurring workflow companion.',
      },
      {
        name: 'Saved-to-Applied Conversion Rate',
        formulaOrDefinition: '% of bookmarked opportunities moved to `Applied` before the closing deadline',
        day30Target: '25%',
        day90Target: '40%',
        whyItMatters: 'Measures real-world student action, not passive bookmarking.',
      },
    ],
  },
  {
    category: 'Organic Growth',
    metrics: [
      {
        name: 'Campus Peer / WhatsApp Share Ratio',
        formulaOrDefinition: '% of weekly active users sharing an opportunity or cohort preset link with peers',
        day30Target: '10%',
        day90Target: '18%',
        whyItMatters: 'Tracks zero-CAC word-of-mouth velocity across Indian college hostels and clubs.',
      },
    ],
  },
];
