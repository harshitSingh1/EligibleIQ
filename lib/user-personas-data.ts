import { AcademicStage } from '@/lib/opportunities-data';

export type PersonaCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export type MvpPriorityRole =
  | 'Primary MVP Persona (Signature Experience)'
  | 'Co-Primary MVP Persona (High-Urgency Action)'
  | 'Secondary MVP Persona (Early Discovery & Retention)'
  | 'Secondary MVP Persona (Post-Campus Transition)'
  | 'Secondary MVP Persona (Qualification-Specific Wedge)'
  | 'Expansion / Guardrail Persona (Do Not Drive Early MVP Scope)';

export type EpistemicLabel =
  | 'Evidence-Backed (Platform & Ecosystem Audit)'
  | 'Strategic Assumption (Derived from Prompt 3)'
  | 'Provisional Hypothesis (Requires User Interviews)'
  | 'Illustrative Persona Detail (For Concrete Journey Modeling)';

export interface UserPersona {
  id: string;
  code: PersonaCode;
  archetypeName: string;
  provisionalNotice: string;
  mvpRole: MvpPriorityRole;
  representativeName: string; // Illustrative
  shortProfile: string;
  careerAndAcademicContext: {
    academicStage: string;
    degreeAndBranch: string;
    graduationBatch: string;
    institutionContext: string;
    locationAndConnectivity: string;
    timeAvailability: string;
    applicationExperience: string;
  };
  primaryGoals: string[];
  currentDiscoveryMethods: string[];
  majorFrustrations: string[];
  triggerToSeekMaukaLoop: string;
  functionalNeeds: string[];
  emotionalNeeds: string[];
  informationRequiredToTrust: string[];
  likelyObjections: string[];
  accessibilityAndUsabilityConsiderations: string[];
  featuresValuedMost: string[];
  featuresProbablyNotNeeded: string[];
  whatMakesThemReturn: string[];
  whatMakesThemStopUsing: string[];
  provisionalSuccessScenario: string;
  assumptionsRequiringValidation: {
    assumption: string;
    epistemicType: EpistemicLabel;
    validationMethod: string;
  }[];
  candidateSuccessMetrics: {
    metricName: string;
    definition: string;
    targetDirection: string;
  }[];
  livePassportPreset: {
    academicStage: AcademicStage;
    graduationYear: number;
    degree: string;
    branch: string;
    experienceMonths: number;
    skills: string[];
    qualifiedExams: string[];
  };
}

export interface JobToBeDoneItem {
  id: string;
  code: string;
  personaCode: PersonaCode | 'ALL';
  personaLabel: string;
  jobCategory:
    | 'Eligibility & Discovery'
    | 'Deadline & Urgency'
    | 'Preparation & Recurring Cycles'
    | 'Verification & Trust'
    | 'Tracking & Organization';
  situationTrigger: string;
  jobStatement: string;
  coreQuoteForm: string;
  obstaclePreventingSuccess: string;
  desiredOutcome: string;
  emotionalResult: string;
  currentAlternative: string;
  whyAlternativeIsInsufficient: string;
  provisionalRanking: {
    expectedFrequency: 'Daily / Multiple times a week' | 'Weekly' | 'Monthly / Seasonal';
    urgencyScore: number; // 1-10 provisional
    impactScore: number; // 1-10 provisional
    evidenceConfidence: 'Medium (Supported by Market Audit)' | 'Provisional (Needs Interview Validation)';
  };
}

export const PERSONA_MVP_HIERARCHY_SUMMARY = {
  researchStatusBanner:
    'PROVISIONAL RESEARCH ARTIFACT: No live student interviews or survey percentages have been fabricated. All personas, JTBD rankings, and success targets below distinguish between platform audit evidence, strategic assumptions, illustrative details, and hypotheses awaiting human validation.',
  primaryMvpPersona: {
    code: 'B' as PersonaCode,
    title: 'Persona B (Second-Year Opportunity Builder) — Primary MVP Anchor',
    rationale:
      'Second-year B.Tech/STEM students experience the full breadth of MaukaLoop’s differentiation: they need cross-category discovery (summer research fellowships, corporate diversity cohorts, open-source stipends, hackathons, and internships), benefit most from 60-day Preparation Windows before annual programs open, and have 2.5 years of college remaining to compound retention and peer word-of-mouth.',
  },
  coPrimaryMvpPersona: {
    code: 'C' as PersonaCode,
    title: 'Persona C (Final-Year Placement Seeker) — Co-Primary High-Urgency Segment',
    rationale:
      'Final-year students face acute, daily urgency around graduation-batch eligibility (e.g., 2027 batch), off-campus drives, deadline tracking, and avoiding expired/ghost links. Serving them validates our high-frequency application tracker and link-freshness verification.',
  },
  secondaryPersonas: [
    'Persona A (First-Year Explorer) — Validates beginner-safe onboarding, simulation vs. internship clarity, and zero-overwhelm filtering.',
    'Persona D (Recent Graduate / Fresher) — Validates 0-experience filtering, apprenticeships, and post-graduation batch matching.',
    'Persona E (Exam-Qualified / Specialist Candidate) — Validates GATE / CSIR-NET / NQT qualification filters and official government/research notification parsing.',
  ],
  guardrailPersona: {
    code: 'F' as PersonaCode,
    title: 'Persona F (Early-Career Working Professional, 1–3 Yrs) — Expansion Guardrail Only',
    rationale:
      'Included to test how experience-level filtering can suppress student-only noise later without turning MaukaLoop into a generic horizontal job board like Naukri or LinkedIn during the MVP phase.',
  },
};

export const USER_PERSONAS: UserPersona[] = [
  {
    id: 'persona-a',
    code: 'A',
    archetypeName: 'First-Year Explorer',
    provisionalNotice:
      'Provisional Persona — Illustrative context grounded in Indian engineering academic calendars; behavioral hypotheses require validation with 1st-year undergraduates.',
    mvpRole: 'Secondary MVP Persona (Early Discovery & Retention)',
    representativeName: 'Aarav Sharma (Illustrative)',
    shortProfile:
      'First-year B.Tech student who wants to start early and explore student programs, beginner hackathons, and virtual job simulations without getting overwhelmed by final-year placement requirements.',
    careerAndAcademicContext: {
      academicStage: 'First Year (Semester 2)',
      degreeAndBranch: 'B.Tech in Computer Science or Electronics',
      graduationBatch: 'Class of 2029',
      institutionContext:
        'State government or private engineering college in a Tier-2 city where formal Training & Placement Office (TPO) activity only starts in late 3rd year.',
      locationAndConnectivity:
        'Hostel Wi-Fi with occasional evening throttling + 4G/5G Android smartphone as primary browsing device.',
      timeAvailability:
        '4–6 hours/week between first-year engineering physics/math labs and club inductions.',
      applicationExperience:
        'Zero formal resume or internship applications submitted yet; unfamiliar with corporate ATS portals.',
    },
    primaryGoals: [
      'Discover what legitimate opportunities actually accept 1st-year students.',
      'Understand the difference between a real paid internship, a self-paced virtual simulation, a hackathon, and a paid training course.',
      'Learn which foundational skills or projects to build now so they qualify for 2nd-year cohorts (e.g., STEP, GSoC, research internships) next year.',
    ],
    currentDiscoveryMethods: [
      'Senior hostel mates and college coding club WhatsApp groups.',
      'YouTube "1st Year Roadmap" videos and Instagram Reels.',
      'Unstop and Internshala (often encountering listings requiring advanced skills or 3rd/4th year status).',
    ],
    majorFrustrations: [
      '90% of "student internships" on job boards reject 1st-year students or require full-stack production experience.',
      'Predatory "pay ₹4,500 for an internship certificate" schemes targeting gullible freshmen on WhatsApp and social media.',
      'Finding out about first/second-year programs (like Google STEP or Github Externships) weeks after the window closed.',
    ],
    triggerToSeekMaukaLoop:
      'A senior in the college coding club shares a MaukaLoop "First-Year Friendly & Beginner Programs" link in the freshmen WhatsApp group.',
    functionalNeeds: [
      'Explicit "First Year Eligible" filter that hides final-year full-time job noise.',
      'Clear category badges distinguishing Virtual Simulations (unpaid learning) from Paid Internships and Scholarships.',
      'Historical "Preparation Window" cards showing recurring programs they can prepare for over the next 3–6 months.',
    ],
    emotionalNeeds: [
      'Reassurance that they are not "already behind" their peers.',
      'Protection from scam training-cum-internship traps.',
      'Clarity and low cognitive load without intimidating jargon.',
    ],
    informationRequiredToTrust: [
      'Explicit statement: "No prior work experience required" or "Open to First-Year Undergraduates".',
      'Clear disclosure of whether an opportunity is free to enter and whether it is a simulation, scholarship, or internship.',
      'Direct link to the official university, government, or corporate page.',
    ],
    likelyObjections: [
      '"I don’t have a resume or GitHub portfolio yet—there’s no point signing up for an opportunity platform now."',
      '"Is this going to spam my phone or try to sell me a coding course?"',
    ],
    accessibilityAndUsabilityConsiderations: [
      'Must work smoothly on budget Android viewports (360px–412px width) without horizontal table overflow.',
      'Plain-language tooltips explaining terms like "Stipend", "Virtual Simulation", "LoR", and "Open Source Stipend".',
    ],
    featuresValuedMost: [
      '1-Click "First-Year Friendly" Radar Lens.',
      'Clear category labelling (Simulation vs. Internship vs. Scholarship).',
      'Follow Recurring Program (Preparation Window reminders).',
    ],
    featuresProbablyNotNeeded: [
      'Multi-stage interview/offer negotiation Kanban columns.',
      'GATE/CSIR-NET exam score filters.',
      'Salary/CTC comparison filters.',
    ],
    whatMakesThemReturn: [
      'Low-noise monthly/weekly digest showing newly opened beginner programs and scholarship deadlines.',
      'Preparation Window reminders when they transition from 1st year to 2nd year.',
    ],
    whatMakesThemStopUsing: [
      'Being shown senior SDE roles requiring 2 years of experience.',
      'Encountering even one paid-course upsell disguised as an internship.',
    ],
    provisionalSuccessScenario:
      'Visits anonymously via a classmate link, selects "First Year", discovers a verified government scholarship and a free employer virtual simulation within 45 seconds, understands why they qualify, and bookmarks a recurring open-source program for next semester.',
    assumptionsRequiringValidation: [
      {
        assumption:
          'First-year students value seeing upcoming 2nd-year recurring programs in a "Prep Window" state rather than only currently open listings.',
        epistemicType: 'Provisional Hypothesis (Requires User Interviews)',
        validationMethod:
          'Usability test with 8–10 first-year students measuring bookmark rates on Prep Window cards vs. open beginner listings.',
      },
      {
        assumption:
          'First-year students frequently confuse paid EdTech training courses and virtual simulations with real employment internships.',
        epistemicType: 'Strategic Assumption (Derived from Prompt 3)',
        validationMethod:
          'Comprehension test asking freshmen to classify 5 real-world listings with and without MaukaLoop’s explicit category labels.',
      },
    ],
    candidateSuccessMetrics: [
      {
        metricName: 'Time-to-First-Beginner-Save',
        definition: 'Median seconds from landing to saving or clicking a First-Year eligible opportunity.',
        targetDirection: '< 60 seconds (Candidate Target)',
      },
      {
        metricName: 'Category Comprehension Rate',
        definition: '% of 1st-year test users who accurately distinguish a Virtual Simulation from a Paid Internship on card inspection.',
        targetDirection: '>= 90% in usability testing',
      },
    ],
    livePassportPreset: {
      academicStage: 'First Year',
      graduationYear: 2029,
      degree: 'B.Tech / B.E.',
      branch: 'Computer Science & Engineering (CSE)',
      experienceMonths: 0,
      skills: ['C', 'Python', 'HTML/CSS'],
      qualifiedExams: ['JEE Main / Advanced'],
    },
  },
  {
    id: 'persona-b',
    code: 'B',
    archetypeName: 'Second-Year Opportunity Builder',
    provisionalNotice:
      'Provisional Primary MVP Persona — Anchors the Signature Product Experience from Prompt 3; hypotheses require validation with 2nd/3rd-year STEM students.',
    mvpRole: 'Primary MVP Persona (Signature Experience)',
    representativeName: 'anya Verma (Illustrative)',
    shortProfile:
      'Second-year B.Tech student determined to build real experience—through research fellowships, corporate student programs, open-source stipends, and hackathons—before campus placements begin in third/fourth year.',
    careerAndAcademicContext: {
      academicStage: 'Second Year (Semester 4)',
      degreeAndBranch: 'B.Tech in CSE / ECE / Electrical',
      graduationBatch: 'Class of 2028',
      institutionContext:
        'Tier-2/Tier-3 engineering college where only 4–5 service companies visit for internships; students must hunt prestigious summer research and product cohorts independently.',
      locationAndConnectivity:
        'Laptop in evening + mobile phone between lectures; moderate campus Wi-Fi.',
      timeAvailability:
        '6–8 hours/week; juggles semester exams, DSA practice, and project building.',
      applicationExperience:
        'Has participated in 1–2 college hackathons; preparing first applications for IIT summer fellowships and corporate diversity/student cohorts.',
    },
    primaryGoals: [
      'Secure a high-signal summer internship, IIT/IISc/IASc research fellowship, or open-source stipend (GSoC/LFX).',
      'Know 30–60 days in advance when annual cohorts (Google STEP, Amazon WoW, Flipkart GWC, IASc SRFP) open so she can arrange faculty recommendation letters or project proposals.',
      'Instantly verify whether her exact combination of Year (2nd Year), Batch (2028), Branch, and CGPA meets the official rules.',
    ],
    currentDiscoveryMethods: [
      'LinkedIn posts from seniors who already got selected (often posted after applications close).',
      'Unstop for corporate hackathons and Devfolio for builder sprints.',
      'Manually checking individual IIT websites and GitHub repositories for summer internships.',
    ],
    majorFrustrations: [
      'Discovering an IIT Summer Research Fellowship or corporate cohort 2 days before the deadline—when obtaining a college NOC or faculty LoR takes 5 days.',
      'Opening 20 internship links only to find buried text stating "Only for 2027 graduating batch (3rd year)".',
      'Tracking saved fellowships, hackathons, and internships across a messy Notion page or WhatsApp "Saved Messages" chat.',
    ],
    triggerToSeekMaukaLoop:
      'Realizes winter/summer fellowship season is approaching and wants one place that tracks both open applications and upcoming preparation windows for her exact graduation batch.',
    functionalNeeds: [
      'Cross-category discovery combining corporate student programs, academic research fellowships, open-source stipends, hackathons, and internships.',
      'Rule-by-rule eligibility audit (`Eligible based on your profile` vs. `Check one requirement`).',
      'Preparation Window tracking with explicit historical basis notes and required document checklists (NOC, LoR, SOP, transcript).',
    ],
    emotionalNeeds: [
      'Sense of control and agency over her career trajectory despite attending a non-Tier-1 college.',
      'Confidence that she is investing preparation hours into opportunities she actually qualifies for.',
    ],
    informationRequiredToTrust: [
      'Direct link to the official `.ac.in`, `.gov.in`, or corporate program page.',
      'Visible `Last Checked` date and clear distinction between `Officially announced` deadlines and `Estimated from historical cycle` windows.',
      'Exact breakdown of which eligibility criteria matched her profile and which require manual confirmation.',
    ],
    likelyObjections: [
      '"How do I know your eligibility check is accurate and won’t make me miss a program I actually qualify for?"',
      '"Are the recurring program dates confirmed or just guesses?"',
    ],
    accessibilityAndUsabilityConsiderations: [
      'Fast scannability between classes on mobile, paired with a detailed side drawer on laptop for reviewing preparation checklists and exporting `.ics` calendar deadlines.',
    ],
    featuresValuedMost: [
      'Opportunity Passport with plain-English rule-by-rule eligibility breakdown.',
      'Recurring Program Preparation Window radar with historical cycle transparency.',
      'Unified Cross-Portal Tracker (`Saved → Preparing → Applied`) with `.ics` calendar export.',
    ],
    featuresProbablyNotNeeded: [
      'Experienced lateral hiring filters (2+ years work experience).',
      'In-app video courses or paid placement bootcamps.',
    ],
    whatMakesThemReturn: [
      'Updating application stages from `Saved` to `Preparing` to `Applied`.',
      'Checking 72-hour closing-soon reminders and newly verified research/corporate cohorts.',
    ],
    whatMakesThemStopUsing: [
      'False eligibility claims (marking her "Eligible" for a 3rd-year-only program) or misrepresenting historical cycle estimates as confirmed official dates.',
    ],
    provisionalSuccessScenario:
      'Configures her 2nd-Year B.Tech Passport in 20 seconds, discovers an open corporate mentorship cohort and an upcoming research fellowship in its preparation window, sees that she needs a faculty recommendation letter, moves it to "Preparing" in her tracker, and completes the official application 5 days before the deadline.',
    assumptionsRequiringValidation: [
      {
        assumption:
          'Second-year students will actively use a cross-category feed (combining research fellowships, open-source programs, and corporate cohorts) rather than preferring separate vertical sites.',
        epistemicType: 'Strategic Assumption (Derived from Prompt 3)',
        validationMethod:
          'Session analytics (`EXP-02`): measure % of 2nd-year users who save >=2 distinct opportunity categories.',
      },
      {
        assumption:
          'Showing required preparation documents (NOC, LoR, SOP) early increases completed external applications.',
        epistemicType: 'Provisional Hypothesis (Requires User Interviews)',
        validationMethod:
          'Follow-up interviews with 15 student tracker users comparing `Preparing -> Applied` conversion.',
      },
    ],
    candidateSuccessMetrics: [
      {
        metricName: 'Cross-Category Save Rate',
        definition: '% of 2nd-year users saving opportunities across >=2 categories.',
        targetDirection: '>= 35% (Candidate Target)',
      },
      {
        metricName: 'Prep-Window Return Rate',
        definition: '% of users who follow a recurring program and return when the official window opens.',
        targetDirection: '>= 30% (Candidate Target)',
      },
    ],
    livePassportPreset: {
      academicStage: 'Second Year',
      graduationYear: 2028,
      degree: 'B.Tech / B.E.',
      branch: 'Computer Science & Engineering (CSE)',
      experienceMonths: 0,
      skills: ['Python', 'C++', 'Data Structures', 'TypeScript', 'Git'],
      qualifiedExams: ['JEE Main / Advanced'],
    },
  },
  {
    id: 'persona-c',
    code: 'C',
    archetypeName: 'Final-Year Placement Seeker',
    provisionalNotice:
      'Provisional Co-Primary MVP Persona — Represents both software and core/non-CS engineering seniors seeking off-campus drives and internships.',
    mvpRole: 'Co-Primary MVP Persona (High-Urgency Action)',
    representativeName: 'Rohan Deshmukh (Illustrative)',
    shortProfile:
      'Final-year B.Tech student (across core Mechanical/ECE or CS/IT) actively hunting off-campus fresher drives, graduate engineer trainee (GET) roles, and 6-month semester internships with PPO conversion.',
    careerAndAcademicContext: {
      academicStage: 'Final Year (Semester 7/8)',
      degreeAndBranch: 'B.Tech in Electronics, Mechanical, or Information Technology',
      graduationBatch: 'Class of 2027',
      institutionContext:
        'Campus placement season is underway, but core branch or product roles are scarce on campus; relies heavily on off-campus drives.',
      locationAndConnectivity:
        'High mobile usage (checking Telegram/WhatsApp job alerts multiple times a day) + laptop for online assessments and ATS forms.',
      timeAvailability:
        'High urgency (10+ hours/week dedicated to applications, aptitude/coding tests, and final-year project).',
      applicationExperience:
        'Has applied to 30+ drives across Workday, Superset, Naukri, and Telegram links; fatigued by ghost listings and ad-wall blogs.',
    },
    primaryGoals: [
      'Find live, verified off-campus fresher drives and 6-month internships that explicitly accept his graduation batch (`2027`) and engineering branch.',
      'Apply immediately on the official employer portal before rolling off-campus forms hit their applicant cap and close.',
      'Track which companies he has applied to, which online assessments (OAs) are pending, and which deadlines close in the next 48 hours.',
    ],
    currentDiscoveryMethods: [
      'Telegram off-campus channels, Freshersworld/FreshersNow, UpNxtWork, LinkedIn Jobs, and college TPO notices.',
    ],
    majorFrustrations: [
      'Clicking a Telegram job link, scrolling past 6 display ads on two intermediate blogs, and landing on a Workday page that says "This job is no longer available".',
      'Spending 25 minutes filling an ATS form before noticing the role requires "2025/2026 passouts only" or "CS/IT only (ECE/Mech not eligible)".',
      'Losing track of 40 external applications across different company portals.',
    ],
    triggerToSeekMaukaLoop:
      'Frustrated after missing an off-campus Graduate Engineer Trainee / SDE drive because the link he found on social media was 5 days late.',
    functionalNeeds: [
      'Strict Graduation Batch (`2027`) and Degree/Branch filtering.',
      '1-click direct navigation to the canonical official employer URL (zero intermediate ad blogs).',
      'Visible freshness (`Last Checked` date + `Just Discovered` lens) and broken-link reporting.',
      'Manual Application Tracker (`Saved → Applied → Assessment → Interview → Offer/Rejected`).',
    ],
    emotionalNeeds: [
      'Speed and respect for his time during a high-stress placement season.',
      'Honesty about what is verified and whether a rolling drive might close early.',
    ],
    informationRequiredToTrust: [
      'Exact graduating batch and branch eligibility.',
      'Compensation / CTC or stipend clarity (and whether a bond or training fee exists).',
      'Direct corporate ATS or PSU domain URL + `Last Checked` timestamp.',
    ],
    likelyObjections: [
      '"Does MaukaLoop actually check if the link is still open, or is it just reposting old links like fresher blogs?"',
      '"I’m in ECE/Mechanical—will this platform only show software roles?"',
    ],
    accessibilityAndUsabilityConsiderations: [
      'Ultra-fast filter toggles for Batch + Work Mode + Category; zero unnecessary modal friction before opening the official application link.',
    ],
    featuresValuedMost: [
      'Graduation Batch & Branch Eligibility Filter.',
      'Direct Official Source Link + `Last Checked` Timestamp.',
      'Manual Application Tracker & Closing-Soon Alerts.',
    ],
    featuresProbablyNotNeeded: [
      'Introductory first-year virtual simulations.',
      'Long-horizon 12-month preparation roadmaps.',
    ],
    whatMakesThemReturn: [
      'Daily/every-2-day check of the "Just Discovered" and "Closing Soon" lenses for their batch.',
      'Updating external application stages as online assessment emails arrive.',
    ],
    whatMakesThemStopUsing: [
      'Encountering dead/expired application links that are still marked "Active" or being forced through multi-step signup walls just to open an official URL.',
    ],
    provisionalSuccessScenario:
      'Filters by "Final Year · Batch 2027", immediately spots 3 eligible off-campus drives (including a core/hardware or PSU trainee role), verifies branch eligibility in 10 seconds, applies directly on the official portal, and logs the application as "Applied" in his tracker.',
    assumptionsRequiringValidation: [
      {
        assumption:
          'Final-year students will manually update external application stages (`Applied`, `Assessment`, `Interview`) inside MaukaLoop even though MaukaLoop cannot auto-sync with external employer ATS portals.',
        epistemicType: 'Provisional Hypothesis (Requires User Interviews)',
        validationMethod:
          'Cohort retention test (`EXP-07`) measuring % of final-year users who update >=2 tracker statuses over 14 days.',
      },
    ],
    candidateSuccessMetrics: [
      {
        metricName: 'Ineligible Listing Encounter Rate',
        definition: '% of cards in filtered "Recommended" view that disqualify the user’s graduation batch or degree.',
        targetDirection: '0% on confirmed batch rules',
      },
      {
        metricName: 'Saved-to-Applied Tracker Conversion',
        definition: '% of saved opportunities manually marked as Applied before deadline.',
        targetDirection: '>= 30% (Candidate Target)',
      },
    ],
    livePassportPreset: {
      academicStage: 'Final Year',
      graduationYear: 2027,
      degree: 'B.Tech / B.E.',
      branch: 'Electronics & Communication (ECE)',
      experienceMonths: 2,
      skills: ['Embedded C', 'VLSI', 'Python', 'SQL', 'Linux'],
      qualifiedExams: ['GATE'],
    },
  },
  {
    id: 'persona-d',
    code: 'D',
    archetypeName: 'Recent Graduate or Fresher',
    provisionalNotice:
      'Provisional Secondary MVP Persona — Models post-graduation job, apprenticeship, and graduate-eligible fellowship seekers (0–12 months experience).',
    mvpRole: 'Secondary MVP Persona (Post-Campus Transition)',
    representativeName: 'Priya Nair (Illustrative)',
    shortProfile:
      'Recent graduate (0–6 months post-college) looking for genuine zero-experience entry-level roles, national apprenticeships (NATS/PSU), and fellowships that accept recent graduates rather than enrolled students only.',
    careerAndAcademicContext: {
      academicStage: 'Recent Graduate',
      degreeAndBranch: 'B.Tech / B.Sc / BCA / MCA',
      graduationBatch: 'Class of 2026',
      institutionContext:
        'Graduated without a satisfactory campus offer or had an offer delayed/revoked; no longer has access to college campus placement portals.',
      locationAndConnectivity:
        'Home broadband or mobile data; open to relocating to Bengaluru, Pune, Hyderabad, NCR, or remote work.',
      timeAvailability: 'Full-time job search & skill sharpening (20+ hours/week).',
      applicationExperience:
        'High volume of applications on LinkedIn and Naukri, but frustrated by "Entry Level" roles asking for 2–3 years of experience.',
    },
    primaryGoals: [
      'Filter specifically for opportunities that accept already-graduated candidates (`2025`/`2026` batches) with 0–12 months experience.',
      'Distinguish internships that accept recent graduates from internships strictly restricted to currently enrolled college students.',
      'Discover government/PSU graduate apprenticeships and private fresher drives before registration windows close.',
    ],
    currentDiscoveryMethods: [
      'Naukri, LinkedIn Jobs, Indeed, Freshersworld, and YouTube/Telegram fresher job channels.',
    ],
    majorFrustrations: [
      'Mainstream job boards tagging roles requiring "2+ years of production React/Java experience" as "Entry Level".',
      'Student internship portals rejecting her because she has already graduated and cannot provide a current college bonafide/enrollment letter.',
      'Unclear experience requirements and ghost job listings that remain open for months.',
    ],
    triggerToSeekMaukaLoop:
      'Wants a filter that strictly separates "Enrolled Students Only" from "Recent Graduates Eligible (0–1 Year Experience)".',
    functionalNeeds: [
      'Explicit `Recent Graduate` academic stage + `Graduation Batch (2026)` + `Max Experience <= 12 Months` matching.',
      'Clear separation between Graduate Apprenticeships, Fresher Full-Time Jobs, and Graduate-Eligible Internships.',
      'Personal application pipeline tracker with interview/assessment notes.',
    ],
    emotionalNeeds: [
      'Dignity and clarity during a stressful post-graduation search; zero predatory "pay ₹35,000 for a guaranteed job" traps.',
    ],
    informationRequiredToTrust: [
      'Explicit confirmation that `Recent Graduates (Class of 2026)` are eligible.',
      'Maximum experience threshold clearly extracted from the official JD.',
      'Official company career page or government apprenticeship portal link.',
    ],
    likelyObjections: [
      '"Is MaukaLoop only for college students still in 1st–3rd year?"',
      '"Will the internships shown here reject me because I already graduated?"',
    ],
    accessibilityAndUsabilityConsiderations: [
      'Clear badge on internship cards indicating whether "Enrolled Students Only" or "Recent Graduates Accepted".',
    ],
    featuresValuedMost: [
      'Zero-Experience & Recent-Graduate Eligibility Filter.',
      'Fresher Jobs, Off-Campus Drives, & Apprenticeships categories.',
      'External Application Status & Notes Tracker.',
    ],
    featuresProbablyNotNeeded: [
      'First-year campus ambassador programs or student-only inter-college quizzes.',
    ],
    whatMakesThemReturn: [
      'Reliable verification of newly opened 2025/2026 batch drives and PSU/government graduate notifications.',
    ],
    whatMakesThemStopUsing: [
      'Being shown internships that require a current college enrollment certificate when her profile is set to `Recent Graduate`.',
    ],
    provisionalSuccessScenario:
      'Selects "Recent Graduate · Batch 2026 · 0 Months Experience", immediately sees Student-Only internships flagged as "Not eligible based on the listed criteria", focuses on 4 verified Fresher Jobs and Graduate Apprenticeships, applies on the official portals, and tracks her assessment dates.',
    assumptionsRequiringValidation: [
      {
        assumption:
          'Explicitly flagging "Enrolled Students Only" vs. "Recent Graduates Accepted" saves significant wasted application effort for recent graduates.',
        epistemicType: 'Strategic Assumption (Derived from Prompt 3)',
        validationMethod:
          'Task test with 10 recent graduates comparing eligibility precision against LinkedIn/Internshala.',
      },
    ],
    candidateSuccessMetrics: [
      {
        metricName: 'Graduate-Eligibility Precision',
        definition: '% of opportunities marked "Eligible" for Recent Graduates that do not require active student enrollment.',
        targetDirection: '>= 98% accuracy',
      },
      {
        metricName: 'Repeat Tracker Sessions',
        definition: '% of graduate users returning >=2 times per week to manage tracked applications.',
        targetDirection: '>= 35% (Candidate Target)',
      },
    ],
    livePassportPreset: {
      academicStage: 'Recent Graduate',
      graduationYear: 2026,
      degree: 'B.Tech / B.E.',
      branch: 'Information Technology (IT)',
      experienceMonths: 0,
      skills: ['Java', 'SQL', 'React', 'TypeScript', 'REST APIs'],
      qualifiedExams: ['TCS NQT'],
    },
  },
  {
    id: 'persona-e',
    code: 'E',
    archetypeName: 'Exam-Qualified or Specialist Candidate',
    provisionalNotice:
      'Provisional Secondary MVP Persona — Models candidates whose eligibility depends on national exams (GATE, CSIR-NET, UGC-NET, NQT) or specialized disciplines.',
    mvpRole: 'Secondary MVP Persona (Qualification-Specific Wedge)',
    representativeName: 'Karthik Iyer (Illustrative)',
    shortProfile:
      'Final-year or postgraduate/research aspirant who has qualified a national competitive examination (such as GATE, CSIR-NET, or TCS NQT) and needs to track public-sector, national lab (DRDO/ISRO/CSIR), and AICTE fellowship notifications that accept his qualification.',
    careerAndAcademicContext: {
      academicStage: 'Final Year or Postgraduate / Research Aspirant',
      degreeAndBranch: 'B.Tech / M.Tech / M.Sc (Engineering or Life/Physical Sciences)',
      graduationBatch: 'Class of 2026 / 2027',
      institutionContext:
        'Prepared rigorously for GATE or CSIR-NET; now must monitor dozens of separate PSU, IIT, NIT, and national lab advertisement PDFs because each institute opens its own application portal on different dates.',
      locationAndConnectivity:
        'Desktop/laptop for downloading official PDF advertisements and checking score/discipline tables + mobile for deadline alerts.',
      timeAvailability: 'Moderate; focused on research projects, interviews, or M.Tech/PhD admissions.',
      applicationExperience:
        'Accustomed to reading government PDF notifications, advertisement numbers, and strict discipline/age/score cutoffs.',
    },
    primaryGoals: [
      'Discover all active PSU, DRDO/ISRO/BARC, CSIR JRF, and institutional openings that accept his specific examination (`GATE` or `CSIR-NET`) and discipline.',
      'Inspect the official notification link directly without clicking through clickbait "Sarkari Result" clone sites.',
      'Understand clearly that qualifying an exam makes him eligible to apply, without any false promise of a guaranteed interview or selection.',
    ],
    currentDiscoveryMethods: [
      'Freshersworld, BioTecNika, coaching institute Telegram channels, Employment News, and manual checking of PSU/IIT websites.',
    ],
    majorFrustrations: [
      'Exam-linked notifications are scattered across 50+ `.gov.in` and `.ac.in` websites with short 15–21 day windows.',
      'Clickbait aggregator blogs that copy-paste outdated previous-year cutoff tables or hide the official PDF notification link.',
      'Missing a DRDO, ISRO, or IIT JRF deadline because there was no unified calendar reminder.',
    ],
    triggerToSeekMaukaLoop:
      'After receiving his GATE / CSIR-NET scorecard, wants a clean, verified radar of every legitimate opportunity where that qualification unlocks eligibility.',
    functionalNeeds: [
      'Structured `Qualified National Examinations` filter (`GATE`, `CSIR-NET`, `UGC-NET`, `CAT`, `TCS NQT`).',
      'Transparent distinction between confirmed criteria (`Requires GATE qualification`) and detailed PDF clauses (`Check one requirement: verify discipline code & cutoff score in official notice`).',
      'Direct link to the official `.gov.in` / `.ac.in` notification and `Last Checked` timestamp.',
    ],
    emotionalNeeds: [
      'High institutional credibility and precision; zero sensationalism or fake "100% job guarantee" claims.',
    ],
    informationRequiredToTrust: [
      'Exact examination accepted (`GATE`, `CSIR-NET`, etc.), eligible degrees/disciplines, compensation/stipend (e.g., ₹37,000/mo JRF or PSU pay scale), and direct official portal URL.',
    ],
    likelyObjections: [
      '"Can an automated platform accurately capture nuanced government PDF eligibility rules?"',
      '"Does matching my GATE tag mean my specific GATE paper code and score cutoff are verified?"',
    ],
    accessibilityAndUsabilityConsiderations: [
      'Must never claim "100% Guaranteed Eligible" when a government notification has paper-code, category-relaxation, or cutoff nuances—must surface `Check one requirement` with a direct link to the official notice.',
    ],
    featuresValuedMost: [
      'National Exam Qualification Filter (`GATE`, `CSIR-NET`, `NQT`).',
      'Government & Research Fellowship Category Coverage.',
      'Traceable Official Source Link & Honest Eligibility Caveats.',
    ],
    featuresProbablyNotNeeded: [
      'Beginner coding bootcamps or 1st-year virtual job simulations.',
    ],
    whatMakesThemReturn: [
      'Timely alerts whenever a verified national lab, PSU, or research institute publishes a new exam-linked notification.',
    ],
    whatMakesThemStopUsing: [
      'Overstating eligibility (e.g., ignoring that a GATE score or specific discipline code must still be verified on the official PDF) or linking to third-party blog rewrites instead of the official portal.',
    ],
    provisionalSuccessScenario:
      'Adds "GATE" to his Opportunity Passport, filters for Government & Research opportunities, discovers a verified ISRO/DRDO or IIT research fellowship, sees that his degree and GATE qualification match while being prompted to verify his exact discipline code on the official `.gov.in` circular, and saves the deadline to his calendar.',
    assumptionsRequiringValidation: [
      {
        assumption:
          'Exam-qualified candidates prefer a transparent "Qualification Matched — Verify Paper Code & Cutoff in Official PDF" prompt over a simplistic binary match.',
        epistemicType: 'Provisional Hypothesis (Requires User Interviews)',
        validationMethod:
          'Walkthrough interviews with 8 GATE / CSIR-NET qualifiers evaluating trust in MaukaLoop’s eligibility drawer.',
      },
    ],
    candidateSuccessMetrics: [
      {
        metricName: 'Qualification Match Traceability',
        definition: '% of exam-linked listings with a working direct link to the official notification and explicit exam tag.',
        targetDirection: '100% of published exam-linked records',
      },
    ],
    livePassportPreset: {
      academicStage: 'Final Year',
      graduationYear: 2027,
      degree: 'M.Tech / MCA',
      branch: 'Computer Science & Engineering (CSE)',
      experienceMonths: 0,
      skills: ['Machine Learning', 'Python', 'Algorithms', 'C++'],
      qualifiedExams: ['GATE', 'UGC-NET / CSIR-NET'],
    },
  },
  {
    id: 'persona-f',
    code: 'F',
    archetypeName: 'Early-Career Working Professional (1–3 Yrs)',
    provisionalNotice:
      'Provisional Expansion / Guardrail Persona — Secondary audience used to test experience boundaries without diluting MaukaLoop’s student-first MVP positioning.',
    mvpRole: 'Expansion / Guardrail Persona (Do Not Drive Early MVP Scope)',
    representativeName: 'Vikramjit Sen (Illustrative)',
    shortProfile:
      'Software engineer or analyst with ~1.5 to 2.5 years of experience at an IT services firm looking to transition to a product company, apply for global fellowships/open-source stipends open to non-students, or pursue specialized certifications.',
    careerAndAcademicContext: {
      academicStage: 'Early Professional (1-3 yrs)',
      degreeAndBranch: 'B.Tech graduate working full-time',
      graduationBatch: 'Class of 2024 / 2025',
      institutionContext:
        'Working 9–10 hours/day in an entry-level role; has limited evening bandwidth and zero patience for undergraduate campus contests.',
      locationAndConnectivity: 'High-speed broadband + mobile.',
      timeAvailability: '3–4 hours/week on weekends.',
      applicationExperience: 'Experienced with LinkedIn, Wellfound, Instahyre, and Cutshort.',
    },
    primaryGoals: [
      'Discover high-signal fellowships (e.g., policy/impact/open-source cohorts open to professionals), early-career product roles (1–3 yrs), and advanced hackathons without wading through undergraduate-only listings.',
      'Control alert frequency strictly (e.g., Weekly or Closing-Soon Only) so work hours are not interrupted.',
    ],
    currentDiscoveryMethods: [
      'LinkedIn, Wellfound, Instahyre, Cutshort, and niche newsletters.',
    ],
    majorFrustrations: [
      'Student opportunity platforms flooding his feed with "1st/2nd Year Campus Ambassador" or "2027 Batch Only" internships.',
      'Mainstream job portals sending 15 irrelevant recruiter spam emails per day.',
    ],
    triggerToSeekMaukaLoop:
      'Exploring specialized fellowships, open-source stipends (like LFX/Outreachy/GSoC open-to-all tracks), or verified early-career roles.',
    functionalNeeds: [
      'Ability to set stage to `Early Professional (1-3 yrs)` and `Experience Months (18–30)` so student-only opportunities are automatically marked ineligible or filtered out.',
      'Quiet hours and low-noise digest controls (`Weekly` or `Closing Soon Only`).',
    ],
    emotionalNeeds: [
      'High signal-to-noise ratio; zero undergraduate gamification or campus clutter.',
    ],
    informationRequiredToTrust: [
      'Clear confirmation that working professionals (non-students) and his experience bracket (`1–3 years`) are eligible.',
      'Compensation/stipend transparency and official source URL.',
    ],
    likelyObjections: [
      '"MaukaLoop looks like a college student portal—90% of listings won’t apply to someone with 2 years of experience."',
    ],
    accessibilityAndUsabilityConsiderations: [
      'When `Early Professional (1-3 yrs)` is selected in the Opportunity Passport, the `Recommended` lens must immediately hide undergraduate-only internships.',
    ],
    featuresValuedMost: [
      'Experience-Level & Academic-Stage Disqualification Filter (hiding student-only noise).',
      'Low-noise Digest & Quiet-Hours Controls.',
      'External Application Tracker & Calendar Export.',
    ],
    featuresProbablyNotNeeded: [
      'Academic year (1st/2nd/3rd year) filters, college NOC checklists, or beginner virtual simulations.',
    ],
    whatMakesThemReturn: [
      'Curated weekly digest of verified fellowships, open-source programs, and early-career roles that actually accept 1–3 year professionals.',
    ],
    whatMakesThemStopUsing: [
      'Receiving even a single notification for an undergraduate-only internship.',
    ],
    provisionalSuccessScenario:
      'Sets his Opportunity Passport to "Early Professional (1–3 yrs) · 20 Months Experience", activates the Recommended lens, sees undergraduate-only internships automatically filtered out, bookmarks a global open-source program and an early-career role, and sets his digest to "Closing Soon Only".',
    assumptionsRequiringValidation: [
      {
        assumption:
          'Early-career professionals (1–3 yrs) have enough overlap in fellowships, hackathons, and early-career roles to use MaukaLoop alongside Wellfound/Instahyre if student-only listings are cleanly suppressed.',
        epistemicType: 'Provisional Hypothesis (Requires User Interviews)',
        validationMethod:
          'Defer until Phase 2 after winning the core undergraduate B.Tech wedge; test with 10 alumni users.',
      },
    ],
    candidateSuccessMetrics: [
      {
        metricName: 'Student-Only Noise Suppression Rate',
        definition: '% of undergraduate-only listings automatically excluded when `Early Professional` + `Recommended` lens is active.',
        targetDirection: '100% exclusion of student-only listings in Recommended view',
      },
    ],
    livePassportPreset: {
      academicStage: 'Early Career (0-3 Yrs)',
      graduationYear: 2024,
      degree: 'B.Tech / B.E.',
      branch: 'Computer Science & Engineering (CSE)',
      experienceMonths: 20,
      skills: ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Docker'],
      qualifiedExams: ['GATE'],
    },
  },
];

export const JOBS_TO_BE_DONE_LIST: JobToBeDoneItem[] = [
  {
    id: 'jtbd-1',
    code: 'JTBD-01',
    personaCode: 'B',
    personaLabel: 'Persona B (2nd-Yr Builder) & Persona C (Final-Yr Seeker)',
    jobCategory: 'Eligibility & Discovery',
    situationTrigger:
      'When I have 20 minutes between college lectures or lab sessions and want to find opportunities worth applying to this week,',
    jobStatement:
      'Help me instantly filter for opportunities where my exact academic year, graduation batch, and degree branch qualify,',
    coreQuoteForm: 'Help me find internships and programs I can actually apply for right now.',
    obstaclePreventingSuccess:
      'Most portals bury batch and branch restrictions ("Only 2027 batch", "Only CSE", "Only enrolled students") deep inside PDFs or external JD paragraphs.',
    desiredOutcome:
      'So I spend my limited time preparing strong applications instead of reading 25 disqualifying notices.',
    emotionalResult: 'Relief, clarity, and confidence that my effort is not wasted.',
    currentAlternative:
      'Opening 20+ tabs from Telegram channels, LinkedIn, and Unstop and manually Ctrl+F searching for "2027" or "2nd year".',
    whyAlternativeIsInsufficient:
      'Takes 45+ minutes per session and still results in missed restrictions or abandoned forms.',
    provisionalRanking: {
      expectedFrequency: 'Daily / Multiple times a week',
      urgencyScore: 10,
      impactScore: 10,
      evidenceConfidence: 'Medium (Supported by Market Audit)',
    },
  },
  {
    id: 'jtbd-2',
    code: 'JTBD-02',
    personaCode: 'ALL',
    personaLabel: 'All Personas (Especially B, C, E)',
    jobCategory: 'Deadline & Urgency',
    situationTrigger:
      'When multiple internships, fellowships, and off-campus drives are open across different websites during peak semester exams,',
    jobStatement:
      'Surface which eligible opportunities are closing within the next 72 hours to 7 days,',
    coreQuoteForm: 'Tell me which opportunities are closing soon while I still have time to act.',
    obstaclePreventingSuccess:
      'Social media algorithms and chronological WhatsApp forwards often surface opportunities on the very last day—or after the form has closed.',
    desiredOutcome:
      'So I can prioritize urgent applications first and never discover a career-defining opportunity after the deadline.',
    emotionalResult: 'Control over time and elimination of "fear of missing out too late".',
    currentAlternative:
      'Relying on random WhatsApp group forwards or manually checking saved browser bookmarks.',
    whyAlternativeIsInsufficient:
      'Browser bookmarks have no deadline countdowns and WhatsApp forwards have no urgency sorting.',
    provisionalRanking: {
      expectedFrequency: 'Daily / Multiple times a week',
      urgencyScore: 10,
      impactScore: 9,
      evidenceConfidence: 'Medium (Supported by Market Audit)',
    },
  },
  {
    id: 'jtbd-3',
    code: 'JTBD-03',
    personaCode: 'B',
    personaLabel: 'Persona A (1st-Yr Explorer) & Persona B (2nd-Yr Builder)',
    jobCategory: 'Preparation & Recurring Cycles',
    situationTrigger:
      'When prestigious annual programs (like Google STEP, GSoC, IASc Summer Research Fellowship, or Smart India Hackathon) require weeks of prior preparation, faculty LoRs, or project proposals,',
    jobStatement:
      'Alert me 30–60 days before the historical application window typically opens and show me what documents or skills to prepare,',
    coreQuoteForm: 'Tell me what I should prepare before a recurring program opens.',
    obstaclePreventingSuccess:
      'Traditional job boards delete listings the moment a cycle closes, leaving 1st and 2nd-year students completely unaware of the program until next year’s deadline crunch.',
    desiredOutcome:
      'So I have my faculty recommendation letter, GitHub portfolio, or research writeup ready on Day 1 of the application window.',
    emotionalResult: 'Preparedness and equal footing with students from elite Tier-1 campuses.',
    currentAlternative:
      'Hoping a college senior mentions the program early or watching scattered YouTube roadmap videos.',
    whyAlternativeIsInsufficient:
      'Tier-2/Tier-3 colleges often lack alumni cohorts who have completed these programs.',
    provisionalRanking: {
      expectedFrequency: 'Monthly / Seasonal',
      urgencyScore: 8,
      impactScore: 10,
      evidenceConfidence: 'Provisional (Needs Interview Validation)',
    },
  },
  {
    id: 'jtbd-4',
    code: 'JTBD-04',
    personaCode: 'C',
    personaLabel: 'Persona C (Final-Yr Seeker) & Persona D (Recent Graduate)',
    jobCategory: 'Verification & Trust',
    situationTrigger:
      'When I see an off-campus recruitment drive or internship link shared online,',
    jobStatement:
      'Verify whether the link points to an official source, when it was last checked, and whether it is a genuine opportunity vs. a paid training course or expired post,',
    coreQuoteForm: 'Help me avoid wasting time on expired, misleading, or scam listings.',
    obstaclePreventingSuccess:
      'Ad-monetized fresher blogs and social media pages keep expired drives live for SEO traffic and mix paid EdTech courses into internship feeds.',
    desiredOutcome:
      'So I can click straight through to the canonical official portal with confidence.',
    emotionalResult: 'Trust and safety from predatory pay-to-intern schemes.',
    currentAlternative:
      'Clicking through 3 redirect blogs and manually inspecting the final URL domain.',
    whyAlternativeIsInsufficient:
      'High friction, mobile ad popups, and wasted time on closed Workday/Greenhouse forms.',
    provisionalRanking: {
      expectedFrequency: 'Daily / Multiple times a week',
      urgencyScore: 9,
      impactScore: 9,
      evidenceConfidence: 'Medium (Supported by Market Audit)',
    },
  },
  {
    id: 'jtbd-5',
    code: 'JTBD-05',
    personaCode: 'A',
    personaLabel: 'Persona A (1st-Yr) & Persona B (2nd-Yr)',
    jobCategory: 'Eligibility & Discovery',
    situationTrigger:
      'When I only know about standard software internships and campus placements,',
    jobStatement:
      'Expose me to verified government internships, research fellowships, corporate diversity cohorts, scholarships, and open-source stipends in one view,',
    coreQuoteForm: 'Help me discover legitimate opportunities I didn’t even know existed.',
    obstaclePreventingSuccess:
      'Students cannot search by keyword for programs (like IASc SRFP, AICTE TULIP, or LFX Mentorship) whose names they have never heard.',
    desiredOutcome:
      'So I unlock non-traditional career pathways and funded fellowships beyond crowded mass-recruiter drives.',
    emotionalResult: 'Inspiration and expanded career horizon.',
    currentAlternative:
      'Checking only Internshala or LinkedIn Jobs.',
    whyAlternativeIsInsufficient:
      'Single-vertical job boards never surface academic fellowships, government portals, or scholarships.',
    provisionalRanking: {
      expectedFrequency: 'Weekly',
      urgencyScore: 8,
      impactScore: 9,
      evidenceConfidence: 'Medium (Supported by Market Audit)',
    },
  },
  {
    id: 'jtbd-6',
    code: 'JTBD-06',
    personaCode: 'C',
    personaLabel: 'Persona B, Persona C & Persona D',
    jobCategory: 'Tracking & Organization',
    situationTrigger:
      'When I have saved or applied to 10–25 opportunities across external corporate career pages, IIT portals, and government sites,',
    jobStatement:
      'Let me track my personal stage (Saved, Preparing, Applied, Assessment, Interview, Outcome) and personal notes in one unified workspace,',
    coreQuoteForm: 'Let me remember which opportunities I saved and applied to across the web.',
    obstaclePreventingSuccess:
      'Closed trackers on Internshala or Unstop only record applications submitted inside their own platform.',
    desiredOutcome:
      'So I never forget to submit a saved application before its deadline or lose track of pending assessments.',
    emotionalResult: 'Organizational peace of mind.',
    currentAlternative:
      'Maintaining a manual Google Sheet, Notion table, or browser bookmark folder.',
    whyAlternativeIsInsufficient:
      'Spreadsheets require manual copy-pasting of deadlines and URLs and do not highlight closing-soon items automatically.',
    provisionalRanking: {
      expectedFrequency: 'Weekly',
      urgencyScore: 8,
      impactScore: 8,
      evidenceConfidence: 'Provisional (Needs Interview Validation)',
    },
  },
  {
    id: 'jtbd-7',
    code: 'JTBD-07',
    personaCode: 'E',
    personaLabel: 'Persona E (Exam-Qualified Candidate)',
    jobCategory: 'Eligibility & Discovery',
    situationTrigger:
      'When I have qualified GATE, CSIR-NET, UGC-NET, or TCS NQT,',
    jobStatement:
      'Filter specifically for public-sector, research institute (ISRO/DRDO/CSIR/IIT), and fellowship openings that recognize my examination,',
    coreQuoteForm: 'Show me verified official notifications where my exam score unlocks eligibility.',
    obstaclePreventingSuccess:
      'National labs and PSUs publish separate PDF circulars on independent subdomains without a central structured filter.',
    desiredOutcome:
      'So I can inspect the official notification requirements and apply within the short 15–21 day window.',
    emotionalResult: 'Confidence that my hard-earned exam qualification is put to full use.',
    currentAlternative:
      'Scanning Sarkari job blogs and coaching Telegram channels.',
    whyAlternativeIsInsufficient:
      'High noise from unrelated clerical exams and missing research institute JRF circulars.',
    provisionalRanking: {
      expectedFrequency: 'Weekly',
      urgencyScore: 9,
      impactScore: 8,
      evidenceConfidence: 'Medium (Supported by Market Audit)',
    },
  },
  {
    id: 'jtbd-8',
    code: 'JTBD-08',
    personaCode: 'F',
    personaLabel: 'Persona F (Working Professional, 1–3 Yrs)',
    jobCategory: 'Eligibility & Discovery',
    situationTrigger:
      'When I have 1–3 years of full-time work experience and explore fellowships, open-source cohorts, or early-career switches,',
    jobStatement:
      'Filter out undergraduate-only internships and campus contests while surfacing opportunities that accept working professionals,',
    coreQuoteForm: 'Help me identify the next useful opportunity without student-only noise.',
    obstaclePreventingSuccess:
      'Student platforms mix campus ambassador and 2nd-year-only listings into the main feed.',
    desiredOutcome:
      'So I can quickly evaluate relevant professional fellowships and early-career roles during limited weekend time.',
    emotionalResult: 'Efficiency and zero notification fatigue.',
    currentAlternative:
      'Using LinkedIn/Wellfound for jobs and ignoring fellowship platforms altogether.',
    whyAlternativeIsInsufficient:
      'Misses high-value professional fellowships and open-source programs.',
    provisionalRanking: {
      expectedFrequency: 'Weekly',
      urgencyScore: 6,
      impactScore: 7,
      evidenceConfidence: 'Provisional (Needs Interview Validation)',
    },
  },
];
