import { OpportunityCategory } from '@/lib/opportunities-data';
import {
  CategoryPillarConfig,
  CategoryDiscoveryConfig,
  QuickDiscoveryShortcut,
  DiscoveryFilterState,
  DiscoverySortOption,
} from '@/lib/discovery/discovery-types';

export const CATEGORY_PILLARS: CategoryPillarConfig[] = [
  {
    id: 'career_experience',
    title: 'Career & Experience',
    shortTitle: 'Career & Internships',
    description:
      'Product engineering internships, fresher software roles, apprenticeships, corporate student programs, and virtual job simulations.',
    categories: [
      'Internships',
      'Jobs',
      'Apprenticeships',
      'Student programs',
      'Virtual experiences',
    ],
  },
  {
    id: 'financial_aid',
    title: 'Financial Aid & Grants',
    shortTitle: 'Scholarships & Grants',
    description:
      'Merit-cum-means undergraduate scholarships, non-dilutive educational grants, and funded fellowships.',
    categories: ['Scholarships', 'Fellowships'],
  },
  {
    id: 'academic_research',
    title: 'Academic & Research',
    shortTitle: 'Research & Fellowships',
    description:
      'IIT, ISRO, DRDO, and national laboratory research internships, academic fellowships, and scientific computing projects.',
    categories: ['Research', 'Fellowships'],
  },
  {
    id: 'competitions_challenges',
    title: 'Competitions & Challenges',
    shortTitle: 'Hackathons & Open Source',
    description:
      'National engineering hackathons, coding competitions, innovation challenges, and global open-source contributor cohorts.',
    categories: ['Hackathons', 'Competitions', 'Open source'],
  },
  {
    id: 'government_exams',
    title: 'Government & Examinations',
    shortTitle: 'Government & Exams',
    description:
      'Public-sector scientific recruitment, ISRO/DRDO internships, and national qualifier examinations (NQT, GATE).',
    categories: ['Government', 'Exam-based recruitment'],
  },
];

export const CATEGORY_DISCOVERY_CONFIGS: Record<
  OpportunityCategory,
  CategoryDiscoveryConfig
> = {
  Internships: {
    category: 'Internships',
    pillarId: 'career_experience',
    heading: 'Verified Engineering & Product Internships',
    shortDescription:
      'Summer and winter internships with verified stipend disclosures, graduation batch rules, and direct official career portal links.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Research', 'Open source', 'Hackathons', 'Virtual experiences'],
    emptyStateGuidance:
      'No active internships match your current filters. Try expanding your graduation batch or exploring Research and Open Source programs.',
  },
  Jobs: {
    category: 'Jobs',
    pillarId: 'career_experience',
    heading: 'Fresher Jobs & Off-Campus Engineering Drives',
    shortDescription:
      'Entry-level software engineering roles, off-campus drives, and graduate trainee positions for final-year students and recent graduates.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Exam-based recruitment', 'Internships', 'Apprenticeships'],
    emptyStateGuidance:
      'No fresher job drives match these filters right now. Check Exam-based recruitment (such as TCS NQT) or broaden your location filter.',
  },
  Government: {
    category: 'Government',
    pillarId: 'government_exams',
    heading: 'Government, ISRO, DRDO & Public-Sector Opportunities',
    shortDescription:
      'Official research training, public-sector internships, and ministerial technical schemes verified directly against .gov.in / .nic.in portals.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Research', 'Fellowships', 'Exam-based recruitment'],
    emptyStateGuidance:
      'No government listings match your current filter combination. Explore Research or Fellowships for national lab programs.',
  },
  'Exam-based recruitment': {
    category: 'Exam-based recruitment',
    pillarId: 'government_exams',
    heading: 'Competitive & Qualifier Exam-Based Recruitment',
    shortDescription:
      'National qualifier tests (TCS NQT, GATE-linked recruitment) that unlock multiple technical interviews or public-sector cadres.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Jobs', 'Fellowships', 'Government'],
    emptyStateGuidance:
      'No exam-based recruitment drives match your active filters. Try clearing your graduation year filter or checking Jobs.',
  },
  Hackathons: {
    category: 'Hackathons',
    pillarId: 'competitions_challenges',
    heading: 'Engineering Hackathons & PPI Challenges',
    shortDescription:
      'Corporate and national hackathons offering prize pools, prototype mentorship, and Pre-Placement Interview (PPI) pathways.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Competitions', 'Open source', 'Internships'],
    emptyStateGuidance:
      'No active hackathons match your current filters. Check Open source or Competitions for related technical challenges.',
  },
  Competitions: {
    category: 'Competitions',
    pillarId: 'competitions_challenges',
    heading: 'Coding Competitions & Technical Olympiads',
    shortDescription:
      'Algorithmic programming contests, case challenges, and inter-collegiate engineering competitions.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Hackathons', 'Open source', 'Student programs'],
    emptyStateGuidance:
      'There are currently no verified standalone coding competitions open in the catalog. Explore active Hackathons (like Flipkart GRiD) or Open Source cohorts instead.',
  },
  Scholarships: {
    category: 'Scholarships',
    pillarId: 'financial_aid',
    heading: 'Undergraduate & Postgraduate Scholarships',
    shortDescription:
      'Merit-cum-means financial aid, corporate foundation scholarships, and tuition support grants with transparent document checklists.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Fellowships', 'Student programs', 'Research'],
    emptyStateGuidance:
      'No scholarships match your current academic stage or batch filter. First-year students can check Reliance Foundation UG Scholarships, or explore Fellowships.',
  },
  Fellowships: {
    category: 'Fellowships',
    pillarId: 'financial_aid',
    heading: 'Research & Technical Fellowships',
    shortDescription:
      'Funded junior research fellowships (JRF), academic cohorts, and multi-month technical fellowships.',
    defaultSort: 'stipend_high_to_low',
    relatedCategories: ['Research', 'Scholarships', 'Open source'],
    emptyStateGuidance:
      'No fellowships match your current filter selection. Try including GATE-linked fellowships or exploring Research and Open source programs.',
  },
  'Open source': {
    category: 'Open source',
    pillarId: 'competitions_challenges',
    heading: 'Open-Source Programs & Paid Contributor Cohorts',
    shortDescription:
      'Global and Indian open-source mentorship programs (GSoC, FOSSEE) open across academic years without college tier barriers.',
    defaultSort: 'relevance',
    relatedCategories: ['Research', 'Hackathons', 'Student programs'],
    emptyStateGuidance:
      'No open-source programs match your active filters. Try clearing your deadline window filter to view upcoming preparation cycles.',
  },
  'Student programs': {
    category: 'Student programs',
    pillarId: 'career_experience',
    heading: 'Corporate Student Leadership & Campus Developer Programs',
    shortDescription:
      'Developer advocacy cohorts, campus expert fellowships, and technical community leadership programs.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Open source', 'Scholarships', 'Virtual experiences'],
    emptyStateGuidance:
      'No student leadership programs match your current filters. Try expanding your academic stage to First, Second, or Third Year.',
  },
  'Virtual experiences': {
    category: 'Virtual experiences',
    pillarId: 'career_experience',
    heading: 'Self-Paced Virtual Engineering Simulations',
    shortDescription:
      'Open-access industry engineering simulations for skill building. Always explicitly labeled so they are never confused with employment offers.',
    defaultSort: 'relevance',
    relatedCategories: ['Internships', 'Student programs', 'Open source'],
    emptyStateGuidance:
      'No virtual simulations match your current filters. Clear compensation or deadline filters to view rolling self-paced simulations.',
  },
  Research: {
    category: 'Research',
    pillarId: 'academic_research',
    heading: 'Academic & National Laboratory Research Programs',
    shortDescription:
      'Semester-long and summer research attachments at IITs, IISc, ISRO, and national scientific institutions.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Fellowships', 'Government', 'Open source'],
    emptyStateGuidance:
      'No research programs match your current filters. Check Government or Fellowships for related scientific opportunities.',
  },
  Apprenticeships: {
    category: 'Apprenticeships',
    pillarId: 'career_experience',
    heading: 'Technical & Industrial Apprenticeships',
    shortDescription:
      'Structured NATS and industry apprenticeship training programs for graduating diploma and degree engineers.',
    defaultSort: 'deadline_soonest',
    relatedCategories: ['Jobs', 'Internships', 'Government'],
    emptyStateGuidance:
      'There are currently no verified apprenticeships open in the active catalog. Explore verified Internships, Fresher Jobs, or Government training programs.',
  },
};

export const QUICK_DISCOVERY_SHORTCUTS: QuickDiscoveryShortcut[] = [
  {
    id: 'closing_soon',
    label: 'Closing soon',
    description: 'Deadlines within the next 14 days',
    apply: (current: DiscoveryFilterState) => ({
      filters: {
        ...current,
        deadlineWindow: 'within_30d',
        category: 'All',
        categoryPillar: 'all',
        onlyNewlyDiscovered: false,
      },
      sort: 'deadline_soonest' as DiscoverySortOption,
    }),
    isActive: (current, currentSort) =>
      (current.deadlineWindow === 'within_7d' ||
        current.deadlineWindow === 'within_24h' ||
        current.deadlineWindow === 'within_30d') &&
      currentSort === 'deadline_soonest' &&
      current.category === 'All',
  },
  {
    id: 'internships',
    label: 'Internships',
    description: 'Verified engineering & research internships',
    apply: (current: DiscoveryFilterState) => ({
      filters: {
        ...current,
        category: 'Internships',
        categoryPillar: 'all',
        onlyNewlyDiscovered: false,
      },
      sort: 'deadline_soonest',
    }),
    isActive: (current) => current.category === 'Internships',
  },
  {
    id: 'fresher_jobs',
    label: 'Jobs for freshers',
    description: 'Off-campus drives & entry-level roles',
    apply: (current: DiscoveryFilterState) => ({
      filters: {
        ...current,
        category: 'Jobs',
        categoryPillar: 'all',
        onlyNewlyDiscovered: false,
      },
      sort: 'deadline_soonest',
    }),
    isActive: (current) => current.category === 'Jobs',
  },
  {
    id: 'scholarships',
    label: 'Scholarships',
    description: 'Merit & need-based financial grants',
    apply: (current: DiscoveryFilterState) => ({
      filters: {
        ...current,
        category: 'Scholarships',
        categoryPillar: 'all',
        onlyNewlyDiscovered: false,
      },
      sort: 'deadline_soonest',
    }),
    isActive: (current) => current.category === 'Scholarships',
  },
  {
    id: 'government',
    label: 'Government opportunities',
    description: 'ISRO, DRDO & public-sector notices',
    apply: (current: DiscoveryFilterState) => ({
      filters: {
        ...current,
        category: 'Government',
        categoryPillar: 'all',
        onlyNewlyDiscovered: false,
      },
      sort: 'deadline_soonest',
    }),
    isActive: (current) => current.category === 'Government',
  },
  {
    id: 'hackathons',
    label: 'Hackathons',
    description: 'National coding & PPI challenges',
    apply: (current: DiscoveryFilterState) => ({
      filters: {
        ...current,
        category: 'Hackathons',
        categoryPillar: 'all',
        onlyNewlyDiscovered: false,
      },
      sort: 'deadline_soonest',
    }),
    isActive: (current) => current.category === 'Hackathons',
  },
  {
    id: 'research',
    label: 'Research programs',
    description: 'IIT & national lab research cohorts',
    apply: (current: DiscoveryFilterState) => ({
      filters: {
        ...current,
        category: 'Research',
        categoryPillar: 'all',
        onlyNewlyDiscovered: false,
      },
      sort: 'deadline_soonest',
    }),
    isActive: (current) => current.category === 'Research',
  },
  {
    id: 'newly_verified',
    label: 'Newly verified',
    description: 'Recently verified against official sources',
    apply: (current: DiscoveryFilterState) => ({
      filters: {
        ...current,
        category: 'All',
        categoryPillar: 'all',
        sourceVerificationFilter: 'official_only',
        onlyNewlyDiscovered: true,
      },
      sort: 'recently_verified',
    }),
    isActive: (current, currentSort) =>
      current.onlyNewlyDiscovered && currentSort === 'recently_verified',
  },
];
