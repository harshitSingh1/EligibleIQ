import { AcademicStage } from '@/lib/opportunities-data';

export interface BrandCandidate {
  id: string;
  name: string;
  priority: number;
  namingIdea: string;
  direction: 'Hard-Eligibility Matching + Career Intelligence' | 'Indian familiarity + Continuous discovery' | 'Continuous discovery' | 'Progress and possibility' | 'Indian familiarity';
  recommendedTagline: string;
  meaningClarity: 'High' | 'Medium';
  distinctivenessPotential: 'High' | 'Medium-high' | 'Medium' | 'Low-medium';
  emotionalAppeal: 'High' | 'Medium-high' | 'Medium';
  scalability: 'High' | 'Medium-high';
  whyItFits: string;
  strengths: string[];
  risks: string[];
  initialVerdict: string;
  domainCandidates: string[];
  handleCandidate: string;
  // Weighted scores out of 10 for the 7 criteria (Section 2.2)
  criteriaScores: {
    memorability: number; // 20%
    distinctiveness: number; // 20%
    meaningAndPositioning: number; // 15%
    pronunciationAndSpelling: number; // 15%
    scalability: number; // 10%
    visualPotential: number; // 10%
    digitalAndLegalViability: number; // 10%
  };
}

export const NAMING_CRITERIA_WEIGHTS = [
  { key: 'memorability', label: 'Memorability', weight: 20, description: 'Easy to remember after hearing it once' },
  { key: 'distinctiveness', label: 'Distinctiveness', weight: 20, description: 'Does not blend into the existing job-portal market' },
  { key: 'meaningAndPositioning', label: 'Meaning & Positioning', weight: 15, description: 'Connects to opportunity, discovery, timing or progress' },
  { key: 'pronunciationAndSpelling', label: 'Pronunciation & Spelling', weight: 15, description: 'Easy to say and type across India' },
  { key: 'scalability', label: 'Scalability', weight: 10, description: 'Works beyond jobs and internships' },
  { key: 'visualPotential', label: 'Visual Potential', weight: 10, description: 'Can become a distinctive logo and product identity' },
  { key: 'digitalAndLegalViability', label: 'Digital & Legal Viability', weight: 10, description: 'Domain, social handles and trademark can be cleared' },
] as const;

export const BRAND_CANDIDATES: BrandCandidate[] = [
  {
    id: 'eligibleiq',
    name: 'EligibleIQ',
    priority: 1,
    namingIdea: 'Eligible (Hard criteria matching) + IQ (Intelligence & analytics)',
    direction: 'Hard-Eligibility Matching + Career Intelligence',
    recommendedTagline: 'Hard-Eligibility Matching & Opportunity Intelligence',
    meaningClarity: 'High',
    distinctivenessPotential: 'High',
    emotionalAppeal: 'High',
    scalability: 'High',
    whyItFits:
      'Directly reflects the core value proposition: deterministic eligibility checks combined with intelligent opportunity tracking and deadline foresight for Indian students.',
    strengths: [
      'Explicitly highlights eligibility verification, eliminating wasted application effort',
      'Communicates intelligence, clarity, and analytical precision',
      'Pairs with official emblem logo featuring graduation cap, rising e-ribbon, analytics bars, and shooting star',
      'Works universally across scholarships, fellowships, hackathons, and off-campus drives',
    ],
    risks: [
      'Requires clean visual distinction between "Eligible" and "IQ" wordmark elements',
    ],
    initialVerdict: 'Official flagship brand identity. Unifies hard eligibility matching with intelligent opportunity discovery.',
    domainCandidates: [
      'eligibleiq.in',
      'eligibleiq.com',
      'eligibleiq.app',
      'eligibleiq.co.in',
      'joineligibleiq.com',
    ],
    handleCandidate: '@eligibleiq',
    criteriaScores: {
      memorability: 9.8,
      distinctiveness: 9.6,
      meaningAndPositioning: 9.9,
      pronunciationAndSpelling: 9.5,
      scalability: 9.8,
      visualPotential: 9.9,
      digitalAndLegalViability: 9.7,
    },
  },
  {
    id: 'maukapulse',
    name: 'MaukaPulse',
    priority: 2,
    namingIdea: 'The continuous pulse and signal of new opportunities across the ecosystem',
    direction: 'Indian familiarity + Continuous discovery',
    recommendedTagline: "Stay ahead of what's next.",
    meaningClarity: 'High',
    distinctivenessPotential: 'Medium',
    emotionalAppeal: 'High',
    scalability: 'High',
    whyItFits:
      'Represents a continuous live signal of what is happening across company portals, scholarships and student competitions.',
    strengths: [
      'Energetic and modern feel',
      'Suggests fresh information and timely updates',
      'Works well with a visual identity based on signals and movement',
    ],
    risks: [
      'May sound like a general news or trend-monitoring platform',
      'Less immediately connected to saving and tracking applications',
    ],
    initialVerdict: 'Strong alternative if the desired personality is more energetic and technology-oriented.',
    domainCandidates: ['maukapulse.com', 'maukapulse.in', 'maukapulse.app'],
    handleCandidate: '@maukapulse',
    criteriaScores: {
      memorability: 8.8,
      distinctiveness: 8.0,
      meaningAndPositioning: 9.0,
      pronunciationAndSpelling: 8.7,
      scalability: 8.6,
      visualPotential: 8.9,
      digitalAndLegalViability: 8.0,
    },
  },
  {
    id: 'nextnudge',
    name: 'NextNudge',
    priority: 3,
    namingIdea: 'A timely nudge toward the next opportunity before the window closes',
    direction: 'Progress and possibility',
    recommendedTagline: 'Your next opportunity, right on time.',
    meaningClarity: 'Medium',
    distinctivenessPotential: 'Medium-high',
    emotionalAppeal: 'High',
    scalability: 'High',
    whyItFits:
      'Emphasizes proactive reminders and helping students take the next step without pressure.',
    strengths: [
      'Friendly and approachable alliteration',
      'Suggests helpful notifications rather than alarmist urgency',
      'Can expand into career guidance and personalized recommendations',
    ],
    risks: [
      'The word "nudge" may imply coaching or habit tracking rather than opportunity discovery',
      'Does not directly communicate the Indian student opportunity ecosystem',
    ],
    initialVerdict: 'Worth considering if the product becomes more personalized and guidance-oriented.',
    domainCandidates: ['nextnudge.in', 'nextnudge.app', 'getnextnudge.com'],
    handleCandidate: '@nextnudge',
    criteriaScores: {
      memorability: 8.7,
      distinctiveness: 8.4,
      meaningAndPositioning: 7.8,
      pronunciationAndSpelling: 9.0,
      scalability: 8.8,
      visualPotential: 8.0,
      digitalAndLegalViability: 7.8,
    },
  },
  {
    id: 'aheadwise',
    name: 'Aheadwise',
    priority: 4,
    namingIdea: 'Getting ahead through better, earlier information and preparation',
    direction: 'Progress and possibility',
    recommendedTagline: 'Know sooner. Act smarter.',
    meaningClarity: 'Medium',
    distinctivenessPotential: 'Medium-high',
    emotionalAppeal: 'Medium',
    scalability: 'High',
    whyItFits:
      'Represents preparation, awareness and informed action for students and early-career professionals.',
    strengths: [
      'Professional and globally scalable',
      'Suitable for both student and early-career audiences',
      'Supports a mature SaaS-style visual identity',
    ],
    risks: [
      'Meaning is somewhat abstract without a tagline',
      'Does not immediately communicate opportunity discovery',
    ],
    initialVerdict: 'Good option for a more professional, globally oriented identity.',
    domainCandidates: ['aheadwise.com', 'aheadwise.in', 'aheadwise.io'],
    handleCandidate: '@aheadwise',
    criteriaScores: {
      memorability: 8.0,
      distinctiveness: 8.5,
      meaningAndPositioning: 7.6,
      pronunciationAndSpelling: 8.9,
      scalability: 9.3,
      visualPotential: 7.9,
      digitalAndLegalViability: 8.1,
    },
  },
  {
    id: 'avasar',
    name: 'Avasar',
    priority: 5,
    namingIdea: 'Sanskrit/Hindi word directly meaning Opportunity and occasion',
    direction: 'Indian familiarity',
    recommendedTagline: 'Find your next possibility.',
    meaningClarity: 'High',
    distinctivenessPotential: 'Low-medium',
    emotionalAppeal: 'High',
    scalability: 'High',
    whyItFits: 'Direct cultural resonance across India for opportunity and career advancement.',
    strengths: [
      'Short and meaningful',
      'Strong cultural familiarity across India',
      'Works across all opportunity categories',
    ],
    risks: [
      'Common word with significant existing government and commercial usage',
      'Exact-match domains and social handles are difficult to secure',
      'Search engine differentiation is challenging',
    ],
    initialVerdict: 'Interesting linguistic direction, but requires thorough availability and trademark research.',
    domainCandidates: ['avasar.app', 'avasar.co.in', 'joinavasar.in'],
    handleCandidate: '@avasarhq',
    criteriaScores: {
      memorability: 8.5,
      distinctiveness: 6.2,
      meaningAndPositioning: 9.0,
      pronunciationAndSpelling: 8.6,
      scalability: 8.5,
      visualPotential: 7.8,
      digitalAndLegalViability: 5.5,
    },
  },
  {
    id: 'opentrail',
    name: 'OpenTrail',
    priority: 6,
    namingIdea: 'A path toward possibilities that students may not yet know exist',
    direction: 'Progress and possibility',
    recommendedTagline: 'Discover the paths ahead.',
    meaningClarity: 'Medium',
    distinctivenessPotential: 'Medium',
    emotionalAppeal: 'Medium-high',
    scalability: 'High',
    whyItFits: 'Suggests exploration, open access and long-term academic-to-career milestones.',
    strengths: [
      'Suggests exploration and progress',
      'Flexible for jobs, research, scholarships and career journeys',
      'Visual potential around paths, routes and milestones',
    ],
    risks: [
      'Could sound like an outdoor, travel or hiking navigation product',
      'Does not immediately communicate time-sensitive deadline alerts',
    ],
    initialVerdict: 'Suitable alternative if the brand emphasizes the long-term student journey.',
    domainCandidates: ['opentrail.in', 'opentrail.app', 'useopentrail.com'],
    handleCandidate: '@opentrail',
    criteriaScores: {
      memorability: 7.9,
      distinctiveness: 7.4,
      meaningAndPositioning: 7.2,
      pronunciationAndSpelling: 9.1,
      scalability: 8.7,
      visualPotential: 8.3,
      digitalAndLegalViability: 7.2,
    },
  },
  {
    id: 'signalahead',
    name: 'SignalAhead',
    priority: 7,
    namingIdea: 'Signals that help people act before opportunities pass',
    direction: 'Continuous discovery',
    recommendedTagline: 'The right signal. Before the deadline.',
    meaningClarity: 'Medium',
    distinctivenessPotential: 'Medium-high',
    emotionalAppeal: 'Medium',
    scalability: 'High',
    whyItFits: 'Connects discovery with timely intelligence and deadline monitoring.',
    strengths: [
      'Connects discovery with timely information',
      'Communicates proactive intelligence',
      'Suitable for a data-driven verification platform',
    ],
    risks: [
      'Sounds more technical and less student-friendly',
      'Could be confused with financial trading or telecom analytics products',
    ],
    initialVerdict: 'Good candidate for a more intelligence-oriented B2B/B2C brand.',
    domainCandidates: ['signalahead.com', 'signalahead.in', 'signalahead.app'],
    handleCandidate: '@signalahead',
    criteriaScores: {
      memorability: 7.8,
      distinctiveness: 8.2,
      meaningAndPositioning: 8.3,
      pronunciationAndSpelling: 8.8,
      scalability: 8.6,
      visualPotential: 8.4,
      digitalAndLegalViability: 8.3,
    },
  },
  {
    id: 'nxtmauka',
    name: 'NxtMauka',
    priority: 8,
    namingIdea: 'The next opportunity',
    direction: 'Indian familiarity',
    recommendedTagline: 'Your next chance starts here.',
    meaningClarity: 'High',
    distinctivenessPotential: 'Medium',
    emotionalAppeal: 'High',
    scalability: 'Medium-high',
    whyItFits: 'Short, energetic India-oriented expression of finding the next chance.',
    strengths: [
      'Short and energetic',
      'Connects opportunity with forward progress',
      'Immediate India-oriented feel',
    ],
    risks: [
      'Abbreviated "Nxt" spelling creates verbal-to-typing friction',
      'May feel trend-dependent or less institutional over time',
    ],
    initialVerdict: 'Secondary candidate rather than a leading recommendation.',
    domainCandidates: ['nxtmauka.com', 'nxtmauka.in'],
    handleCandidate: '@nxtmauka',
    criteriaScores: {
      memorability: 7.6,
      distinctiveness: 7.5,
      meaningAndPositioning: 8.4,
      pronunciationAndSpelling: 6.5,
      scalability: 7.4,
      visualPotential: 7.2,
      digitalAndLegalViability: 8.4,
    },
  },
];

export function computeWeightedBrandScore(candidate: BrandCandidate): number {
  const s = candidate.criteriaScores;
  const total =
    s.memorability * 0.2 +
    s.distinctiveness * 0.2 +
    s.meaningAndPositioning * 0.15 +
    s.pronunciationAndSpelling * 0.15 +
    s.scalability * 0.1 +
    s.visualPotential * 0.1 +
    s.digitalAndLegalViability * 0.1;
  return Number(total.toFixed(2));
}

export const ALTERNATIVE_TAGLINES = [
  { tagline: 'Never find out too late.', direction: 'Emotional, memorable, problem-led (Primary Recommendation)' },
  { tagline: 'Your next opportunity, on time.', direction: 'Direct and product-oriented' },
  { tagline: 'Discover more. Miss less.', direction: 'Short and action-oriented' },
  { tagline: 'Know sooner. Act in time.', direction: 'Practical and intelligence-oriented' },
  { tagline: "Your future doesn't wait.", direction: 'Ambitious and emotional' },
  { tagline: 'Stay ahead of opportunity.', direction: 'Professional and scalable' },
  { tagline: 'Opportunities, before they pass.', direction: 'Clear and descriptive' },
  { tagline: "Find what you didn't know to look for.", direction: 'Discovery-focused' },
  { tagline: 'More possibilities. Fewer missed chances.', direction: 'Broad and aspirational' },
  { tagline: 'The right opportunity, at the right time.', direction: 'Trustworthy and conventional' },
];

export const BRAND_VOICE_COMPARISONS = [
  {
    context: 'Approaching Deadline Alert',
    insteadOf: 'HURRY! LAST CHANCE! APPLY NOW!!!',
    use: "Applications close in 3 days. Review the eligibility requirements and apply if you're interested.",
    principle: 'Timely and informative urgency, never alarming',
  },
  {
    context: 'Eligibility Explanation',
    insteadOf: 'You have an 87% chance of getting this internship.',
    use: 'This internship matches your degree and graduation year. Check the listed skills and experience requirements before applying.',
    principle: 'Transparent rule-based clarity, no hallucinated AI percentages',
  },
  {
    context: 'Closed Opportunity State',
    insteadOf: 'You missed another great opportunity.',
    use: 'This opportunity has closed. You can follow the program to be notified when a new application cycle is announced.',
    principle: 'Supportive and constructive, never shame-based',
  },
  {
    context: 'Platform Value Proposition',
    insteadOf: 'Unlock your limitless potential with our revolutionary AI.',
    use: 'Find relevant opportunities without checking dozens of websites.',
    principle: 'Plain English utility, zero startup buzzwords',
  },
];

export const BRAND_ARCHITECTURE_MODULES = [
  { component: 'Main platform', name: 'MaukaLoop', purpose: 'Overall opportunity discovery and intelligence service' },
  { component: 'Discovery feed', name: 'Opportunity Radar', purpose: 'Personalized, eligibility-aware opportunity feed' },
  { component: 'User profile', name: 'Opportunity Passport', purpose: 'Education, graduation batch, skills, experience and achievements' },
  { component: 'Alerts', name: 'Mauka Alerts', purpose: 'Timely opportunity discovery and deadline notifications' },
  { component: 'Calendar', name: 'Opportunity Calendar', purpose: 'Confirmed deadlines, assessment windows and upcoming events' },
  { component: 'Application management', name: 'Application Tracker', purpose: 'Personal application workflow across 9 stages' },
  { component: 'Recurring programs', name: 'Program Watch', purpose: 'Follow annual programs and receive early preparation reminders' },
  { component: 'Collections', name: 'Opportunity Collections', purpose: 'Curated groups of opportunities by stage and batch' },
];

export const BRAND_COLOR_SYSTEM = [
  { role: 'Primary brand', name: 'Deep Indigo', hex: '#4338CA', usage: 'Primary buttons, active navigation, links, selected filters' },
  { role: 'Primary hover', name: 'Dark Indigo', hex: '#3730A3', usage: 'Interactive hover and focus states' },
  { role: 'Secondary brand', name: 'Teal', hex: '#0F766E', usage: 'Secondary actions, verified-source indicators, positive progress' },
  { role: 'Main background', name: 'Soft White', hex: '#FAFAFC', usage: 'Primary application canvas' },
  { role: 'Surface / cards', name: 'White', hex: '#FFFFFF', usage: 'Opportunity cards, profile modules, search results' },
  { role: 'Primary text', name: 'Deep Slate', hex: '#172033', usage: 'Headings, titles and core body copy' },
  { role: 'Secondary text', name: 'Slate', hex: '#64748B', usage: 'Supporting descriptions and unboxed metadata' },
  { role: 'Borders', name: 'Light Slate', hex: '#E2E8F0', usage: '1px structural card and table dividers' },
  { role: 'Informational accent', name: 'Soft Blue', hex: '#DBEAFE', usage: 'Highlight surfaces and informational callouts' },
  { role: 'Deadline accent', name: 'Warm Amber', hex: '#F59E0B', usage: 'Upcoming deadlines and time-sensitive reminders' },
  { role: 'Success', name: 'Green', hex: '#15803D', usage: 'Eligible status, completed actions, verified checks' },
  { role: 'Error', name: 'Muted Red', hex: '#B91C1C', usage: 'Genuine errors, expired warnings, unmet mandatory criteria' },
];

export function getAudienceStageMessage(stage: AcademicStage): string {
  switch (stage) {
    case 'First Year':
      return "Start discovering opportunities before everyone tells you they're only for final-year students.";
    case 'Second Year':
    case 'Third Year':
      return 'Find internships, hackathons and student programs while you still have time to prepare.';
    case 'Final Year':
      return 'Discover fresher jobs and graduate opportunities before application windows close.';
    case 'Recent Graduate':
    case 'Early Career (0-3 Yrs)':
      return "Find entry-level opportunities that match your background, not just jobs that happen to mention 'fresher'.";
  }
}

export const AUDIENCE_VALIDATION_QUESTIONS = [
  'What do you think this platform does based on the name alone?',
  'Which name do you remember most clearly after five minutes?',
  'How would you spell the name after hearing a friend say it aloud?',
  'Which name feels most trustworthy for verifying official deadlines?',
  'Which name would you feel most comfortable recommending in a college group?',
  'Does the name sound too similar to any existing job portal or app?',
  'What exact phrase would you type into search to find this platform?',
];
