/**
 * EligibleIQ C01.01 Catalogue Coverage Audit & Source Onboarding Intelligence
 *
 * Pure, deterministic audit engine usable in both server routes and client CMS consoles.
 * - Reconciles authoritative Firestore storage against editorial discovery resources,
 *   development fixtures, and sample ingestion configurations.
 * - Measures real opportunity coverage across all 13 canonical categories, degrees,
 *   branches, academic stages, graduation batches, specialized segments (fresher,
 *   exam-linked, summer/winter internships, research institutions, open-source/dev,
 *   scholarships, apprenticeships, virtual simulations, hiring competitions, official
 *   vs non-official sources), verification/freshness gaps, and metadata completeness.
 * - Cross-references editorial resources from `program-directory.ts` and `career-hubs.ts`
 *   against durable Firestore `/sources` to surface onboarding candidates without
 *   ever inventing active openings or auto-approving external URLs.
 */

import { getCanonicalLifecycleStatus } from '@/lib/admin/admin-engine';
import { fixtureIds, hasRecordedVerificationEvidence, isSafePublicHttpUrl } from '@/lib/catalogue/records';
import {
  CAREER_HUBS,
  EXAM_PATHWAYS,
  EXPERIENCE_TRACKS,
  GOV_TECH_ROUTES,
  type CareerHubId,
} from '@/lib/discovery/career-hubs';
import { PROGRAMS } from '@/lib/discovery/program-directory';
import {
  INITIAL_OPPORTUNITIES,
  OPPORTUNITY_CATEGORIES,
  resolveExperienceRequirement,
  type OpportunityCategory,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import { EXAM_PASSPORT_PRESETS } from '@/lib/passport/exam-passport';
import type { ConnectorType } from '@/lib/ingestion/connectors/connector-registry';
import type { DurableSourceDocument } from '@/lib/ingestion/durable-firestore-store';
import type {
  SourceAcquisitionClassification,
  SourceAcquisitionMethod,
  SourceEndpointConfidence,
  SourcePermissionStatus,
  SourceRegistryRecord,
  SourceTaxonomyCategorySlug,
} from '@/lib/ingestion/source-registry';

export type DataLayerKind =
  | 'authoritative_durable'
  | 'editorial_resource'
  | 'development_fixture'
  | 'sample_configuration';

export interface DataLayerClassificationItem {
  id: string;
  name: string;
  location: string;
  layer: DataLayerKind;
  layerLabel: string;
  publishableToStudents: boolean;
  recordCountNote: string;
  purpose: string;
}

export const DATA_ARCHITECTURE_LAYERS: readonly DataLayerClassificationItem[] = [
  {
    id: 'firestore-opportunities',
    name: 'Canonical Opportunity Catalogue & Public Projection',
    location: 'Firestore /opportunities/{id} -> /publicOpportunities/{id}',
    layer: 'authoritative_durable',
    layerLabel: 'Authoritative Firestore',
    publishableToStudents: true,
    recordCountNote: 'Bounded scan up to 500 records in CMS / 300 in analytics',
    purpose:
      'Primary source of truth for student-facing opportunities. Public projection only happens via allowlisted publicCatalogueRecord() on admin publication with verification evidence.',
  },
  {
    id: 'firestore-sources-ingestion',
    name: 'Source Registry, Checkpoints, Runs, Raw & Staging',
    location:
      'Firestore /sources, /ingestionCheckpoints, /ingestionRuns, /ingestionRawRecords, /ingestionStagingItems',
    layer: 'authoritative_durable',
    layerLabel: 'Authoritative Firestore',
    publishableToStudents: false,
    recordCountNote: 'Governed pipeline state',
    purpose:
      'Tracks approved official portals, robots.txt & SSRF allowlists, ETag checkpoints, raw captures, and staged items requiring moderator approval before publication.',
  },
  {
    id: 'firestore-programs-exams',
    name: 'Program & Exam Definitions Store',
    location: 'Firestore /recurringPrograms/{slug}, /examDefinitions/{slug}',
    layer: 'authoritative_durable',
    layerLabel: 'Authoritative Firestore',
    publishableToStudents: true,
    recordCountNote: 'Published records merged conservatively with editorial directory',
    purpose:
      'Durable cycle schedules and qualification definitions curated and verified by admins before public display.',
  },
  {
    id: 'firestore-governance-workers',
    name: 'Organizations, Moderation, Reports, Audit & Workers',
    location:
      'Firestore /organizations, /organizationOpportunitySubmissions, /campaigns, /reports, /adminAuditLogs, /workerRuns, /workerDeadLetters',
    layer: 'authoritative_durable',
    layerLabel: 'Authoritative Firestore',
    publishableToStudents: false,
    recordCountNote: 'Immutable audit & operational state',
    purpose:
      'Stores verified organizer memberships, submission queues, student issue flags, append-only audit trails, and worker durability checkpoints.',
  },
  {
    id: 'editorial-program-directory',
    name: 'Recurring Program & Official Resource Directory',
    location: `lib/discovery/program-directory.ts (${PROGRAMS.length} entries)`,
    layer: 'editorial_resource',
    layerLabel: 'Editorial Discovery Resource',
    publishableToStudents: false,
    recordCountNote: `${PROGRAMS.length} official reference portals (10 core directories + 18 resource pointers)`,
    purpose:
      'Informational preparation guides and official portal pointers marked "Current availability not asserted". Never treated as live openings or auto-approved sources.',
  },
  {
    id: 'editorial-career-hubs',
    name: 'Career Hubs, Pathways & Exam Presets',
    location: `lib/discovery/career-hubs.ts (${Object.keys(CAREER_HUBS).length} hubs) & lib/passport/exam-passport.ts (${EXAM_PASSPORT_PRESETS.length} presets)`,
    layer: 'editorial_resource',
    layerLabel: 'Editorial Discovery Resource',
    publishableToStudents: false,
    recordCountNote: `${Object.keys(CAREER_HUBS).length} career hubs, ${EXAM_PASSPORT_PRESETS.length} exam presets`,
    purpose:
      'Contextual career pathway guides, track taxonomy, and qualification passport templates. Filtered strictly against live verified Firestore records.',
  },
  {
    id: 'dev-fixtures',
    name: 'Development Seed Fixtures (INITIAL_OPPORTUNITIES)',
    location: `lib/opportunities-data.ts (${INITIAL_OPPORTUNITIES.length} records, fixtureIds=${fixtureIds.size})`,
    layer: 'development_fixture',
    layerLabel: 'Development Fixture',
    publishableToStudents: false,
    recordCountNote: `${INITIAL_OPPORTUNITIES.length} non-production fixtures`,
    purpose:
      'Local test and seed fixtures tagged with isDemoData / fixtureIds. Blocked from live public discovery and excluded from authoritative catalogue counts.',
  },
  {
    id: 'sample-ingestion-configs',
    name: 'Sample Ingestion Registry & C-DAC Demo Fixtures',
    location: 'lib/ingestion/ingestion-data.ts (INITIAL_REGISTERED_SOURCES, DEMO_SOURCE_CDAC)',
    layer: 'sample_configuration',
    layerLabel: 'Sample Configuration',
    publishableToStudents: false,
    recordCountNote: '7 sample configs + 1 demo extraction blueprint',
    purpose:
      'Reference schemas for source onboarding and ingestion dry-run testing. Never executed against production Firestore queues.',
  },
];

export const CANONICAL_STAGE_ORDER = [
  'First Year',
  'Second Year',
  'Third Year',
  'Final Year',
  'Recent Graduate',
  'Early Career (0-3 Yrs)',
] as const;

export interface CategoryCoverageAuditRow {
  category: OpportunityCategory;
  total: number;
  published: number;
  pendingOrDraft: number;
  expiredOrArchived: number;
  officiallyVerified: number;
  verifiedThirdParty: number;
  zeroPublishedGap: boolean;
  sharePercent: number | null;
}

export interface AuditDimensionRow {
  label: string;
  total: number;
  publishedCount: number;
  sharePercent: number | null;
}

export interface CoverageSegmentAuditItem {
  key:
    | 'fresher_zero_experience'
    | 'qualification_exam_linked'
    | 'summer_internships'
    | 'winter_year_round_internships'
    | 'research_institutions'
    | 'open_source_developer'
    | 'scholarships'
    | 'apprenticeships'
    | 'virtual_job_simulations'
    | 'hiring_competitions'
    | 'official_sources'
    | 'non_official_sources';
  label: string;
  description: string;
  total: number;
  published: number;
  officiallyVerified: number;
  gapStatus: 'covered' | 'thin' | 'zero';
}

export interface MissingFieldAuditRow {
  key: string;
  label: string;
  totalAffected: number;
  publishedAffected: number;
  severity: 'high' | 'medium' | 'low';
}

export interface CatalogueCoverageAuditReport {
  availability: 'available' | 'empty' | 'unavailable';
  scannedRecordsCount: number;
  publishedCount: number;
  pendingOrDraftCount: number;
  expiredOrArchivedCount: number;
  authoritativeProgramsCount: number | null;
  authoritativeExamsCount: number | null;
  categories: CategoryCoverageAuditRow[];
  zeroPublishedCategories: OpportunityCategory[];
  zeroTotalCategories: OpportunityCategory[];
  degrees: AuditDimensionRow[];
  branches: AuditDimensionRow[];
  stages: AuditDimensionRow[];
  zeroPublishedStages: string[];
  batches: AuditDimensionRow[];
  recordsWithoutBatches: number;
  segments: CoverageSegmentAuditItem[];
  verificationAndFreshness: {
    officiallyVerified: number;
    verifiedThirdParty: number;
    needsReview: number;
    communityUnverified: number;
    rejected: number;
    quarantinedForReview: number;
    missingVerificationEvidence: number;
    staleOver30Days: number;
    neverChecked: number;
  };
  missingFields: MissingFieldAuditRow[];
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const RESEARCH_INSTITUTION_PATTERN =
  /\b(isro|nrsc|iirs|drdo|rac|barc|iit|iisc|iiser|icts|tifr|csir|cdri|nptel|ias|iasc|anrf|insa|nit|iiit|science academies?|national lab|research institute)\b/i;

const UNSPECIFIED_COMPENSATION_PATTERN =
  /^(unknown|not\s+specified|not\s+disclosed|refer\s+to\s+official(?:\s+(?:notice|portal|site))?|see\s+official|tbd|tba|to\s+be\s+(?:announced|decided)|n\/a|none|unspecified|-)$/i;

const UNKNOWN_DEADLINE_PATTERN =
  /^(unknown|not\s+specified|tbd|tba|n\/a|pending|check\s+official|none)$/i;

function parseIsoMs(val: string | undefined): number | null {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : ms;
}

function parseDeadlineMs(deadline: string | undefined): number | null {
  if (!deadline || typeof deadline !== 'string') return null;
  const trimmed = deadline.trim();
  if (!trimmed || trimmed.toLowerCase() === 'rolling') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return parseIsoMs(`${trimmed}T23:59:59+05:30`);
  }
  return parseIsoMs(trimmed);
}

function roundShare(count: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((count / total) * 1000) / 10;
}

function buildAuditDimensionList(
  opps: OpportunityRecord[],
  extract: (o: OpportunityRecord) => string[],
  limit = 16
): AuditDimensionRow[] {
  const counts = new Map<string, { total: number; published: number }>();
  for (const opp of opps) {
    const isPub = getCanonicalLifecycleStatus(opp) === 'published';
    const uniq = Array.from(
      new Set(
        extract(opp)
          .map((v) => v.trim())
          .filter((v) => v.length > 0 && v.toLowerCase() !== 'none')
      )
    );
    for (const val of uniq) {
      const entry = counts.get(val) || { total: 0, published: 0 };
      entry.total += 1;
      if (isPub) entry.published += 1;
      counts.set(val, entry);
    }
  }
  return Array.from(counts.entries())
    .map(([label, c]) => ({
      label,
      total: c.total,
      publishedCount: c.published,
      sharePercent: roundShare(c.total, opps.length),
    }))
    .sort((a, b) => b.publishedCount - a.publishedCount || b.total - a.total || a.label.localeCompare(b.label))
    .slice(0, limit);
}

function isSummerInternshipMatch(opp: OpportunityRecord): boolean {
  if (opp.category !== 'Internships' && opp.category !== 'Research') return false;
  const hay = `${opp.title} ${opp.classification} ${opp.summary} ${opp.importantDates || ''}`.toLowerCase();
  if (/\bsummer\b/.test(hay)) return true;
  const openMs = parseIsoMs(opp.openingDate);
  if (openMs !== null) {
    const month = new Date(openMs).getUTCMonth() + 1;
    if (month >= 3 && month <= 7 && /\bintern/i.test(hay)) return true;
  }
  return false;
}

function isWinterOrYearRoundInternshipMatch(opp: OpportunityRecord): boolean {
  if (opp.category !== 'Internships' && opp.category !== 'Research') return false;
  if (opp.category === 'Research' && !/\binternship\b/i.test(`${opp.title} ${opp.classification}`)) {
    return false;
  }
  const hay = `${opp.title} ${opp.classification} ${opp.summary} ${opp.importantDates || ''}`.toLowerCase();
  if (/\bwinter\b|\byear[- ]?round\b|\b6[- ]?month|\bsemester\b/.test(hay)) return true;
  if (opp.deadlineType === 'Rolling applications' && !isSummerInternshipMatch(opp)) return true;
  const openMs = parseIsoMs(opp.openingDate);
  if (openMs !== null) {
    const month = new Date(openMs).getUTCMonth() + 1;
    if ((month >= 11 || month <= 2) && !isSummerInternshipMatch(opp)) return true;
  }
  return false;
}

function isVirtualSimulationOpportunity(opp: OpportunityRecord): boolean {
  if (opp.category === 'Virtual experiences') return true;
  const hay = `${opp.title} ${opp.classification} ${opp.summary} ${opp.sourceName} ${opp.officialUrl}`;
  return /\b(job\s+sim(?:ulation)?|forage|theforage\.com|self[- ]?paced\s+simulation)\b/i.test(hay);
}

function isResearchInstitutionOpportunity(opp: OpportunityRecord): boolean {
  if (opp.category === 'Research' || opp.category === 'Fellowships') return true;
  const hay = `${opp.organization} ${opp.title} ${opp.sourceName} ${opp.officialUrl}`;
  return RESEARCH_INSTITUTION_PATTERN.test(hay);
}

export function analyzeCatalogueCoverage(input: {
  opportunities: OpportunityRecord[];
  availability?: 'available' | 'unavailable';
  referenceTimeMs?: number;
  authoritativeProgramsCount?: number | null;
  authoritativeExamsCount?: number | null;
}): CatalogueCoverageAuditReport {
  const realOpps = input.opportunities.filter((o) => !o.isDemoData);
  const nowMs = input.referenceTimeMs ?? Date.now();
  const availability =
    input.availability === 'unavailable'
      ? 'unavailable'
      : realOpps.length === 0
        ? 'empty'
        : 'available';

  const catMap = new Map<
    OpportunityCategory,
    {
      total: number;
      published: number;
      pendingOrDraft: number;
      expiredOrArchived: number;
      officiallyVerified: number;
      verifiedThirdParty: number;
    }
  >();

  for (const cat of OPPORTUNITY_CATEGORIES) {
    catMap.set(cat, {
      total: 0,
      published: 0,
      pendingOrDraft: 0,
      expiredOrArchived: 0,
      officiallyVerified: 0,
      verifiedThirdParty: 0,
    });
  }

  let publishedCount = 0;
  let pendingOrDraftCount = 0;
  let expiredOrArchivedCount = 0;
  let recordsWithoutBatches = 0;

  const verificationStats = {
    officiallyVerified: 0,
    verifiedThirdParty: 0,
    needsReview: 0,
    communityUnverified: 0,
    rejected: 0,
    quarantinedForReview: 0,
    missingVerificationEvidence: 0,
    staleOver30Days: 0,
    neverChecked: 0,
  };

  const gapCounters = {
    missingDegrees: { total: 0, published: 0 },
    missingBranches: { total: 0, published: 0 },
    missingStages: { total: 0, published: 0 },
    missingBatches: { total: 0, published: 0 },
    ambiguousEligibility: { total: 0, published: 0 },
    missingOrUnknownDeadline: { total: 0, published: 0 },
    historicallyEstimatedDeadline: { total: 0, published: 0 },
    expiredWhilePublished: { total: 0, published: 0 },
    missingOrUnspecifiedComp: { total: 0, published: 0 },
    invalidOfficialUrl: { total: 0, published: 0 },
  };

  const segmentBuckets: Record<
    CoverageSegmentAuditItem['key'],
    { total: number; published: number; officiallyVerified: number }
  > = {
    fresher_zero_experience: { total: 0, published: 0, officiallyVerified: 0 },
    qualification_exam_linked: { total: 0, published: 0, officiallyVerified: 0 },
    summer_internships: { total: 0, published: 0, officiallyVerified: 0 },
    winter_year_round_internships: { total: 0, published: 0, officiallyVerified: 0 },
    research_institutions: { total: 0, published: 0, officiallyVerified: 0 },
    open_source_developer: { total: 0, published: 0, officiallyVerified: 0 },
    scholarships: { total: 0, published: 0, officiallyVerified: 0 },
    apprenticeships: { total: 0, published: 0, officiallyVerified: 0 },
    virtual_job_simulations: { total: 0, published: 0, officiallyVerified: 0 },
    hiring_competitions: { total: 0, published: 0, officiallyVerified: 0 },
    official_sources: { total: 0, published: 0, officiallyVerified: 0 },
    non_official_sources: { total: 0, published: 0, officiallyVerified: 0 },
  };

  const bumpSeg = (
    key: CoverageSegmentAuditItem['key'],
    isPub: boolean,
    isOff: boolean
  ) => {
    segmentBuckets[key].total += 1;
    if (isPub) segmentBuckets[key].published += 1;
    if (isOff) segmentBuckets[key].officiallyVerified += 1;
  };

  const batchCounts = new Map<number, { total: number; published: number }>();

  for (const opp of realOpps) {
    const lifecycle = getCanonicalLifecycleStatus(opp);
    const isPub = lifecycle === 'published';
    const isOff = opp.verificationStatus === 'officially_verified';

    if (isPub) publishedCount += 1;
    else if (lifecycle === 'expired' || lifecycle === 'archived' || lifecycle === 'rejected') {
      expiredOrArchivedCount += 1;
    } else {
      pendingOrDraftCount += 1;
    }

    const catEntry = catMap.get(opp.category);
    if (catEntry) {
      catEntry.total += 1;
      if (isPub) catEntry.published += 1;
      else if (lifecycle === 'expired' || lifecycle === 'archived' || lifecycle === 'rejected') {
        catEntry.expiredOrArchived += 1;
      } else {
        catEntry.pendingOrDraft += 1;
      }
      if (opp.verificationStatus === 'officially_verified') catEntry.officiallyVerified += 1;
      else if (opp.verificationStatus === 'verified_third_party') catEntry.verifiedThirdParty += 1;
    }

    // Verification & freshness audit
    if (opp.verificationStatus === 'officially_verified') verificationStats.officiallyVerified += 1;
    else if (opp.verificationStatus === 'verified_third_party') verificationStats.verifiedThirdParty += 1;
    else if (opp.verificationStatus === 'needs_review') verificationStats.needsReview += 1;
    else if (opp.verificationStatus === 'rejected') verificationStats.rejected += 1;
    else verificationStats.communityUnverified += 1;

    if (opp.quarantinedForReview) verificationStats.quarantinedForReview += 1;
    if (!hasRecordedVerificationEvidence(opp)) verificationStats.missingVerificationEvidence += 1;

    const checkedMs = parseIsoMs(opp.lastChecked || opp.lastVerifiedAt);
    if (checkedMs === null) {
      verificationStats.neverChecked += 1;
    } else if (nowMs - checkedMs > 30 * ONE_DAY_MS) {
      verificationStats.staleOver30Days += 1;
    }

    // Batches
    const batches = Array.isArray(opp.eligibleBatches) ? opp.eligibleBatches : [];
    if (batches.length === 0) {
      recordsWithoutBatches += 1;
      gapCounters.missingBatches.total += 1;
      if (isPub) gapCounters.missingBatches.published += 1;
    } else {
      for (const yr of Array.from(new Set(batches))) {
        const cur = batchCounts.get(yr) || { total: 0, published: 0 };
        cur.total += 1;
        if (isPub) cur.published += 1;
        batchCounts.set(yr, cur);
      }
    }

    // Missing metadata audit
    if (!Array.isArray(opp.eligibleDegrees) || opp.eligibleDegrees.length === 0) {
      gapCounters.missingDegrees.total += 1;
      if (isPub) gapCounters.missingDegrees.published += 1;
    }
    if (!Array.isArray(opp.eligibleBranches) || opp.eligibleBranches.length === 0) {
      gapCounters.missingBranches.total += 1;
      if (isPub) gapCounters.missingBranches.published += 1;
    }
    if (!Array.isArray(opp.eligibleStages) || opp.eligibleStages.length === 0) {
      gapCounters.missingStages.total += 1;
      if (isPub) gapCounters.missingStages.published += 1;
    }
    if (opp.ambiguousEligibilityNote?.trim()) {
      gapCounters.ambiguousEligibility.total += 1;
      if (isPub) gapCounters.ambiguousEligibility.published += 1;
    }

    const dlTrim = (opp.deadline || '').trim();
    const dlMs = parseDeadlineMs(dlTrim);
    if (!dlTrim || UNKNOWN_DEADLINE_PATTERN.test(dlTrim)) {
      gapCounters.missingOrUnknownDeadline.total += 1;
      if (isPub) gapCounters.missingOrUnknownDeadline.published += 1;
    } else if (opp.deadlineType === 'Historically estimated') {
      gapCounters.historicallyEstimatedDeadline.total += 1;
      if (isPub) gapCounters.historicallyEstimatedDeadline.published += 1;
    }
    if (isPub && (opp.deadlineType === 'Closed' || (dlMs !== null && dlMs < nowMs))) {
      gapCounters.expiredWhilePublished.total += 1;
      gapCounters.expiredWhilePublished.published += 1;
    }

    const compTrim = (opp.compensation || '').trim();
    if (!compTrim || UNSPECIFIED_COMPENSATION_PATTERN.test(compTrim)) {
      gapCounters.missingOrUnspecifiedComp.total += 1;
      if (isPub) gapCounters.missingOrUnspecifiedComp.published += 1;
    }
    if (!isSafePublicHttpUrl(opp.officialUrl)) {
      gapCounters.invalidOfficialUrl.total += 1;
      if (isPub) gapCounters.invalidOfficialUrl.published += 1;
    }

    // Specialized coverage segments
    if (resolveExperienceRequirement(opp).acceptsZeroExperience) {
      bumpSeg('fresher_zero_experience', isPub, isOff);
    }
    if (
      opp.category === 'Exam-based recruitment' ||
      (typeof opp.requiredExam === 'string' &&
        opp.requiredExam.trim().length > 0 &&
        !/^(none|n\/a|unknown|not specified)$/i.test(opp.requiredExam.trim()))
    ) {
      bumpSeg('qualification_exam_linked', isPub, isOff);
    }
    if (isSummerInternshipMatch(opp)) bumpSeg('summer_internships', isPub, isOff);
    if (isWinterOrYearRoundInternshipMatch(opp)) {
      bumpSeg('winter_year_round_internships', isPub, isOff);
    }
    if (isResearchInstitutionOpportunity(opp)) bumpSeg('research_institutions', isPub, isOff);
    if (opp.category === 'Open source' || opp.category === 'Student programs') {
      bumpSeg('open_source_developer', isPub, isOff);
    }
    if (opp.category === 'Scholarships') bumpSeg('scholarships', isPub, isOff);
    if (opp.category === 'Apprenticeships') bumpSeg('apprenticeships', isPub, isOff);
    if (isVirtualSimulationOpportunity(opp)) bumpSeg('virtual_job_simulations', isPub, isOff);
    if (opp.category === 'Hackathons' || opp.category === 'Competitions') {
      bumpSeg('hiring_competitions', isPub, isOff);
    }
    if (opp.sourceType === 'Official source') bumpSeg('official_sources', isPub, isOff);
    else bumpSeg('non_official_sources', isPub, isOff);
  }

  const categories: CategoryCoverageAuditRow[] = OPPORTUNITY_CATEGORIES.map((category) => {
    const c = catMap.get(category)!;
    return {
      category,
      total: c.total,
      published: c.published,
      pendingOrDraft: c.pendingOrDraft,
      expiredOrArchived: c.expiredOrArchived,
      officiallyVerified: c.officiallyVerified,
      verifiedThirdParty: c.verifiedThirdParty,
      zeroPublishedGap: c.published === 0,
      sharePercent: roundShare(c.total, realOpps.length),
    };
  }).sort((a, b) => b.published - a.published || b.total - a.total);

  const degrees = buildAuditDimensionList(realOpps, (o) => o.eligibleDegrees || []);
  const branches = buildAuditDimensionList(realOpps, (o) => o.eligibleBranches || []);

  const stageCounts = buildAuditDimensionList(realOpps, (o) => o.eligibleStages || [], 20);
  const stageLookup = new Map(stageCounts.map((s) => [s.label, s]));
  const stages: AuditDimensionRow[] = CANONICAL_STAGE_ORDER.map((stageLabel) => {
    const hit = stageLookup.get(stageLabel);
    return (
      hit || {
        label: stageLabel,
        total: 0,
        publishedCount: 0,
        sharePercent: realOpps.length > 0 ? 0 : null,
      }
    );
  });

  const batches: AuditDimensionRow[] = Array.from(batchCounts.entries())
    .sort(([a], [b]) => a - b)
    .map(([yr, c]) => ({
      label: String(yr),
      total: c.total,
      publishedCount: c.published,
      sharePercent: roundShare(c.total, realOpps.length),
    }));

  const makeSeg = (
    key: CoverageSegmentAuditItem['key'],
    label: string,
    description: string
  ): CoverageSegmentAuditItem => {
    const b = segmentBuckets[key];
    return {
      key,
      label,
      description,
      total: b.total,
      published: b.published,
      officiallyVerified: b.officiallyVerified,
      gapStatus: b.published === 0 ? 'zero' : b.published < 3 ? 'thin' : 'covered',
    };
  };

  const segments: CoverageSegmentAuditItem[] = [
    makeSeg(
      'fresher_zero_experience',
      'Fresher (0-experience)',
      'maxExperienceMonths === 0 across roles & internships'
    ),
    makeSeg(
      'qualification_exam_linked',
      'Qualification / exam-linked',
      'GATE, TCS iON NQT, UGC/CSIR NET, or Exam-based recruitment'
    ),
    makeSeg(
      'summer_internships',
      'Summer internships',
      'Summer-term internships and research cohorts'
    ),
    makeSeg(
      'winter_year_round_internships',
      'Winter & rolling internships',
      'Winter break, semester-long, or rolling internship intakes'
    ),
    makeSeg(
      'research_institutions',
      'Research institutions',
      'ISRO/IIRS/NRSC, DRDO, BARC, IIT/IISc/IISER/ICTS/CSIR/NPTEL'
    ),
    makeSeg(
      'open_source_developer',
      'Open-source & developer',
      'Open source mentorships & developer student programs'
    ),
    makeSeg(
      'scholarships',
      'Scholarships',
      'National, state, merit, and income-verified schemes'
    ),
    makeSeg(
      'apprenticeships',
      'Apprenticeships',
      'NATS, NAPS, graduate & technician training tracks'
    ),
    makeSeg(
      'virtual_job_simulations',
      'Virtual job simulations',
      'Self-paced practice briefs (explicitly separated from employment)'
    ),
    makeSeg(
      'hiring_competitions',
      'Hiring competitions & hackathons',
      'Hackathons and competitive hiring challenges'
    ),
    makeSeg(
      'official_sources',
      'Official primary sources',
      'sourceType === "Official source" provenance'
    ),
    makeSeg(
      'non_official_sources',
      'Partner / third-party / community',
      'Authorized partners, third-party listings, or community submissions'
    ),
  ];

  const missingFields: MissingFieldAuditRow[] = [
    {
      key: 'missing_official_url',
      label: 'Missing or unsafe official URL',
      totalAffected: gapCounters.invalidOfficialUrl.total,
      publishedAffected: gapCounters.invalidOfficialUrl.published,
      severity: 'high',
    },
    {
      key: 'missing_verification_evidence',
      label: 'Missing explicit verification evidence or provenance',
      totalAffected: verificationStats.missingVerificationEvidence,
      publishedAffected: realOpps.filter(
        (o) => getCanonicalLifecycleStatus(o) === 'published' && !hasRecordedVerificationEvidence(o)
      ).length,
      severity: 'high',
    },
    {
      key: 'expired_while_published',
      label: 'Published listings past deadline or marked Closed',
      totalAffected: gapCounters.expiredWhilePublished.total,
      publishedAffected: gapCounters.expiredWhilePublished.published,
      severity: 'high',
    },
    {
      key: 'missing_deadline',
      label: 'Missing or Unknown deadline',
      totalAffected: gapCounters.missingOrUnknownDeadline.total,
      publishedAffected: gapCounters.missingOrUnknownDeadline.published,
      severity: 'high',
    },
    {
      key: 'historically_estimated_deadline',
      label: 'Historically estimated deadline (not officially confirmed)',
      totalAffected: gapCounters.historicallyEstimatedDeadline.total,
      publishedAffected: gapCounters.historicallyEstimatedDeadline.published,
      severity: 'medium',
    },
    {
      key: 'missing_degrees',
      label: 'Missing eligibleDegrees array',
      totalAffected: gapCounters.missingDegrees.total,
      publishedAffected: gapCounters.missingDegrees.published,
      severity: 'high',
    },
    {
      key: 'missing_branches',
      label: 'Missing eligibleBranches array',
      totalAffected: gapCounters.missingBranches.total,
      publishedAffected: gapCounters.missingBranches.published,
      severity: 'medium',
    },
    {
      key: 'missing_stages',
      label: 'Missing eligibleStages array',
      totalAffected: gapCounters.missingStages.total,
      publishedAffected: gapCounters.missingStages.published,
      severity: 'medium',
    },
    {
      key: 'missing_batches',
      label: 'Missing eligibleBatches (graduation years)',
      totalAffected: gapCounters.missingBatches.total,
      publishedAffected: gapCounters.missingBatches.published,
      severity: 'medium',
    },
    {
      key: 'ambiguous_eligibility',
      label: 'Flagged with ambiguousEligibilityNote for review',
      totalAffected: gapCounters.ambiguousEligibility.total,
      publishedAffected: gapCounters.ambiguousEligibility.published,
      severity: 'medium',
    },
    {
      key: 'missing_compensation',
      label: 'Missing or "Not specified / Unknown" compensation',
      totalAffected: gapCounters.missingOrUnspecifiedComp.total,
      publishedAffected: gapCounters.missingOrUnspecifiedComp.published,
      severity: 'low',
    },
  ];

  return {
    availability,
    scannedRecordsCount: realOpps.length,
    publishedCount,
    pendingOrDraftCount,
    expiredOrArchivedCount,
    authoritativeProgramsCount: input.authoritativeProgramsCount ?? null,
    authoritativeExamsCount: input.authoritativeExamsCount ?? null,
    categories,
    zeroPublishedCategories: categories.filter((c) => c.published === 0).map((c) => c.category),
    zeroTotalCategories: categories.filter((c) => c.total === 0).map((c) => c.category),
    degrees,
    branches,
    stages,
    zeroPublishedStages: stages.filter((s) => s.publishedCount === 0).map((s) => s.label),
    batches,
    recordsWithoutBatches,
    segments,
    verificationAndFreshness: verificationStats,
    missingFields,
  };
}

/* ============================================================================
 * SOURCE ONBOARDING INTELLIGENCE (EDITORIAL RESOURCES -> GOVERNED SOURCES)
 * ========================================================================== */

export interface SourceOnboardingPrefill {
  candidateId: string;
  deterministicSourceId?: string;
  candidateGroup?: string;
  acquisitionClassification?: SourceAcquisitionClassification;
  endpointConfidence?: SourceEndpointConfidence;
  accessRestrictions?: string;
  name: string;
  sourceCategory: SourceTaxonomyCategorySlug;
  ingestionMethod: SourceAcquisitionMethod;
  officialWebsiteUrl: string;
  sourceEndpointUrl: string;
  allowedDomains: string[];
  allowedPaths: string[];
  countryOrRegionScope: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  opportunityCategoriesSupported: OpportunityCategory[];
  permissionStatus: SourcePermissionStatus;
  permissionBasis: string;
  robotsTxtStatus: SourceRegistryRecord['robotsTxtStatus'];
  termsNotes: string;
  attributionRequirement: string;
  evidenceUrls: string[];
  recommendedConnectorType: ConnectorType;
  accessPosture: 'manual_curator_only' | 'public_portal_review_required';
  postureNote: string;
}

export interface SourceOnboardingCandidateItem {
  id: string;
  title: string;
  organization: string;
  url: string;
  canonicalDomain: string;
  originType: 'program_directory' | 'career_hub_guide';
  hubId: CareerHubId;
  institutionGroup:
    | 'Research & Space Labs'
    | 'Defence, Atomic & GovTech'
    | 'Scholarships & Apprenticeships'
    | 'Open Source & Developer Programs'
    | 'Internships, Hiring & Simulations';
  registrationStatus: 'registered_active' | 'registered_inactive' | 'unregistered_candidate';
  matchedSourceId: string | null;
  matchedSourceName: string | null;
  matchedLifecycleState: string | null;
  accessPosture: 'manual_curator_only' | 'public_portal_review_required';
  automationEligible: boolean;
  postureNote: string;
  prefill: SourceOnboardingPrefill;
}

export interface SourceOnboardingAnalysis {
  sourcesAvailability: 'available' | 'unavailable';
  summary: {
    totalResourcesEvaluated: number;
    registeredCount: number;
    registeredActiveCount: number;
    unregisteredCount: number;
    manualCuratorOnlyCount: number;
    publicReviewCandidateCount: number;
  };
  candidates: SourceOnboardingCandidateItem[];
}

function normalizeHost(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return rawUrl
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/^www\./, '');
  }
}

function normalizeUrlOrigin(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.hostname}`;
  } catch {
    return rawUrl;
  }
}

function inferAllowedPathPrefix(rawUrl: string): string[] {
  try {
    const parsed = new URL(rawUrl);
    const path = parsed.pathname.trim();
    if (!path || path === '/') return [];
    const segments = path.split('/').filter(Boolean);
    if (segments.length === 0) return [];
    if (segments.length === 1) return [`/${segments[0]}`];
    return [`/${segments[0]}/${segments[1]}`];
  } catch {
    return [];
  }
}

function classifyCandidatePolicy(params: {
  slug: string;
  title: string;
  organization: string;
  url: string;
  hub: CareerHubId;
  overview: string;
}): {
  institutionGroup: SourceOnboardingCandidateItem['institutionGroup'];
  sourceCategory: SourceTaxonomyCategorySlug;
  accessPosture: 'manual_curator_only' | 'public_portal_review_required';
  ingestionMethod: SourceAcquisitionMethod;
  permissionStatus: SourcePermissionStatus;
  robotsTxtStatus: SourceRegistryRecord['robotsTxtStatus'];
  opportunityCategoriesSupported: OpportunityCategory[];
  regionScope: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  postureNote: string;
} {
  const host = normalizeHost(params.url);
  const hay = `${params.slug} ${params.title} ${params.organization} ${params.overview}`.toLowerCase();

  const isAuthOrPortalGated =
    params.slug === 'aicte-career' ||
    host.includes('student-career-portal.aicte-india.org') ||
    params.slug === 'tcs-ion-nqt' ||
    host.includes('theforage.com') ||
    host.includes('ncs.gov.in') ||
    /account access may be required|no automatic extraction|account-based/i.test(params.overview);

  let institutionGroup: SourceOnboardingCandidateItem['institutionGroup'] =
    'Internships, Hiring & Simulations';
  if (
    params.hub === 'research-fellowships' ||
    /\b(isro|iirs|nrsc|iit|iisc|iiser|icts|tifr|csir|nptel|ias|science academ|isti|anrf)\b/.test(hay)
  ) {
    institutionGroup = 'Research & Space Labs';
  } else if (
    params.hub === 'government-tech' ||
    /\b(barc|drdo|rac|powergrid|ibps|moef|nielit)\b/.test(hay)
  ) {
    institutionGroup = 'Defence, Atomic & GovTech';
  } else if (params.hub === 'scholarships' || params.hub === 'apprenticeships') {
    institutionGroup = 'Scholarships & Apprenticeships';
  } else if (params.hub === 'open-source' || params.hub === 'developer-programs') {
    institutionGroup = 'Open Source & Developer Programs';
  }

  let sourceCategory: SourceTaxonomyCategorySlug = 'official_government_ministry';
  if (
    /\b(iit|iisc|iiser|icts|nptel|academ|csir|university|institute)\b/.test(hay) ||
    host.endsWith('.ac.in') ||
    host.endsWith('.res.in')
  ) {
    sourceCategory = 'official_university_research_institute';
  } else if (
    /\b(tcs|microsoft|google|ibm|cisco|forage|unstop|devpost|kaggle|code for govtech|outreachy|linux foundation)\b/.test(
      hay
    ) &&
    !host.endsWith('.gov.in')
  ) {
    sourceCategory = 'official_corporate_foundation_csr';
  }

  let opportunityCategoriesSupported: OpportunityCategory[] = ['Internships'];
  switch (params.hub) {
    case 'research-fellowships':
      opportunityCategoriesSupported = ['Research', 'Fellowships', 'Internships'];
      break;
    case 'open-source':
      opportunityCategoriesSupported = ['Open source', 'Fellowships'];
      break;
    case 'developer-programs':
      opportunityCategoriesSupported = ['Student programs', 'Open source'];
      break;
    case 'scholarships':
      opportunityCategoriesSupported = ['Scholarships'];
      break;
    case 'apprenticeships':
      opportunityCategoriesSupported = ['Apprenticeships'];
      break;
    case 'virtual-experience':
      opportunityCategoriesSupported = ['Virtual experiences'];
      break;
    case 'hackathons':
      opportunityCategoriesSupported = ['Hackathons', 'Competitions'];
      break;
    case 'exam-to-career':
      opportunityCategoriesSupported = ['Exam-based recruitment', 'Jobs', 'Government'];
      break;
    case 'government-tech':
      opportunityCategoriesSupported = ['Government', 'Exam-based recruitment', 'Jobs'];
      break;
    case 'freshers':
      opportunityCategoriesSupported = ['Jobs'];
      break;
    case 'internships':
    default:
      opportunityCategoriesSupported = ['Internships'];
      break;
  }

  const isGlobal =
    /\b(google|outreachy|linux foundation|forage|microsoft|devpost|kaggle|cisco|ibm|goodfirstissue)\b/.test(
      hay
    ) && !host.endsWith('.in');

  const accessPosture = isAuthOrPortalGated
    ? 'manual_curator_only'
    : 'public_portal_review_required';

  return {
    institutionGroup,
    sourceCategory,
    accessPosture,
    ingestionMethod: isAuthOrPortalGated ? 'manual_submission' : 'permitted_public_web_crawler',
    permissionStatus: 'prohibited_or_unverified',
    robotsTxtStatus: isAuthOrPortalGated ? 'not_applicable' : 'unverified',
    opportunityCategoriesSupported,
    regionScope: isGlobal ? 'Global (Open to India)' : 'Pan-India',
    postureNote: isAuthOrPortalGated
      ? 'Account or portal gating detected; strictly manual curator verification only (never automated crawl).'
      : 'Public official page; review robots.txt and permission terms in Source Studio before enabling automated checks.',
  };
}

function matchRegisteredSource(
  candidateUrl: string,
  sources: DurableSourceDocument[]
): DurableSourceDocument | null {
  const targetHost = normalizeHost(candidateUrl);
  if (!targetHost) return null;

  const matches = sources.filter((src) => {
    const srcHosts = new Set<string>();
    if (src.canonicalDomain) srcHosts.add(src.canonicalDomain.toLowerCase().replace(/^www\./, ''));
    if (src.officialWebsiteUrl) srcHosts.add(normalizeHost(src.officialWebsiteUrl));
    if (src.sourceEndpointUrl) srcHosts.add(normalizeHost(src.sourceEndpointUrl));
    for (const d of src.allowedDomains || []) {
      srcHosts.add(d.toLowerCase().replace(/^www\./, ''));
    }
    return srcHosts.has(targetHost);
  });

  if (matches.length === 0) return null;
  const active = matches.find((m) => m.lifecycleState === 'Active');
  return active || matches[0];
}

export function buildSourceOnboardingCandidates(
  existingSources: DurableSourceDocument[],
  options: { sourcesAvailable?: boolean } = {}
): SourceOnboardingAnalysis {
  const sourcesAvailable = options.sourcesAvailable !== false;
  const seenKeys = new Set<string>();
  const rawEntries: Array<{
    id: string;
    title: string;
    organization: string;
    url: string;
    hub: CareerHubId;
    overview: string;
    originType: 'program_directory' | 'career_hub_guide';
  }> = [];

  for (const p of PROGRAMS) {
    const dedupeKey = `${normalizeHost(p.url)}::${new URL(p.url).pathname.replace(/\/+$/, '') || '/'}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    rawEntries.push({
      id: p.slug,
      title: p.name,
      organization: p.organization,
      url: p.url,
      hub: p.hub,
      overview: p.overview,
      originType: 'program_directory',
    });
  }

  for (const [hubId, hub] of Object.entries(CAREER_HUBS) as Array<
    [CareerHubId, (typeof CAREER_HUBS)[CareerHubId]]
  >) {
    for (const guide of hub.guides) {
      try {
        const host = normalizeHost(guide.url);
        const path = new URL(guide.url).pathname.replace(/\/+$/, '') || '/';
        const dedupeKey = `${host}::${path}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);
        rawEntries.push({
          id: `hub-${hubId}-${host.replace(/[^a-z0-9]+/g, '-')}`,
          title: guide.title,
          organization: guide.title,
          url: guide.url,
          hub: hubId,
          overview: guide.subtitle,
          originType: 'career_hub_guide',
        });
      } catch {
        // Ignore malformed URLs defensively
      }
    }
    for (const track of EXPERIENCE_TRACKS[hubId] || []) {
      try {
        const host = normalizeHost(track.portalUrl);
        const path = new URL(track.portalUrl).pathname.replace(/\/+$/, '') || '/';
        const dedupeKey = `${host}::${path}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);
        rawEntries.push({
          id: `track-${hubId}-${track.id}`,
          title: track.portalLabel,
          organization: track.label,
          url: track.portalUrl,
          hub: hubId,
          overview: track.summary,
          originType: 'career_hub_guide',
        });
      } catch {
        // Ignore malformed URLs defensively
      }
    }
  }

  for (const route of GOV_TECH_ROUTES) {
    try {
      const host = normalizeHost(route.portalUrl);
      const path = new URL(route.portalUrl).pathname.replace(/\/+$/, '') || '/';
      const dedupeKey = `${host}::${path}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        rawEntries.push({
          id: `govtech-${route.id}`,
          title: `${route.domain} (${route.agencies})`,
          organization: route.agencies,
          url: route.portalUrl,
          hub: 'government-tech',
          overview: route.selectionBasis,
          originType: 'career_hub_guide',
        });
      }
    } catch {
      // Ignore
    }
  }

  for (const pathway of EXAM_PATHWAYS) {
    try {
      const host = normalizeHost(pathway.portalUrl);
      const path = new URL(pathway.portalUrl).pathname.replace(/\/+$/, '') || '/';
      const dedupeKey = `${host}::${path}`;
      if (!seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        rawEntries.push({
          id: `pathway-${pathway.id}`,
          title: pathway.portalLabel,
          organization: pathway.title,
          url: pathway.portalUrl,
          hub: 'exam-to-career',
          overview: pathway.distinction,
          originType: 'career_hub_guide',
        });
      }
    } catch {
      // Ignore
    }
  }

  const candidates: SourceOnboardingCandidateItem[] = rawEntries.map((entry) => {
    const canonicalDomain = normalizeHost(entry.url);
    const policy = classifyCandidatePolicy({
      slug: entry.id,
      title: entry.title,
      organization: entry.organization,
      url: entry.url,
      hub: entry.hub,
      overview: entry.overview,
    });
    const matched = sourcesAvailable ? matchRegisteredSource(entry.url, existingSources) : null;
    const registrationStatus: SourceOnboardingCandidateItem['registrationStatus'] = matched
      ? matched.lifecycleState === 'Active'
        ? 'registered_active'
        : 'registered_inactive'
      : 'unregistered_candidate';

    const allowedPaths = inferAllowedPathPrefix(entry.url);
    const officialRoot = normalizeUrlOrigin(entry.url);

    const prefill: SourceOnboardingPrefill = {
      candidateId: entry.id,
      name: entry.title,
      sourceCategory: policy.sourceCategory,
      ingestionMethod: policy.ingestionMethod,
      officialWebsiteUrl: officialRoot,
      sourceEndpointUrl: entry.url,
      allowedDomains: [canonicalDomain],
      allowedPaths,
      countryOrRegionScope: policy.regionScope,
      opportunityCategoriesSupported: policy.opportunityCategoriesSupported,
      permissionStatus: policy.permissionStatus,
      permissionBasis:
        policy.accessPosture === 'manual_curator_only'
          ? `Editorial official resource (${entry.title}). Portal requires user login or manual curator checks; review official terms manually and never configure automated scraping.`
          : `Editorial official resource (${entry.title}). Verify robots.txt and published notice terms before switching status from Draft/Pending Verification to Active.`,
      robotsTxtStatus: policy.robotsTxtStatus,
      termsNotes: entry.overview,
      attributionRequirement: `Cite ${entry.organization} and link directly to the canonical official notice URL.`,
      evidenceUrls: policy.accessPosture === 'manual_curator_only' ? [entry.url] : [entry.url, `${officialRoot}/robots.txt`],
      recommendedConnectorType:
        policy.accessPosture === 'manual_curator_only'
          ? 'manual_and_org_submission'
          : 'permitted_web_crawler',
      accessPosture: policy.accessPosture,
      postureNote: policy.postureNote,
    };

    return {
      id: entry.id,
      title: entry.title,
      organization: entry.organization,
      url: entry.url,
      canonicalDomain,
      originType: entry.originType,
      hubId: entry.hub,
      institutionGroup: policy.institutionGroup,
      registrationStatus,
      matchedSourceId: matched?.id ?? null,
      matchedSourceName: matched?.name ?? null,
      matchedLifecycleState: matched?.lifecycleState ?? null,
      accessPosture: policy.accessPosture,
      automationEligible: policy.accessPosture !== 'manual_curator_only',
      postureNote: policy.postureNote,
      prefill,
    };
  });

  const registeredCount = candidates.filter(
    (c) => c.registrationStatus !== 'unregistered_candidate'
  ).length;
  const registeredActiveCount = candidates.filter(
    (c) => c.registrationStatus === 'registered_active'
  ).length;
  const unregisteredCount = candidates.filter(
    (c) => c.registrationStatus === 'unregistered_candidate'
  ).length;
  const manualCuratorOnlyCount = candidates.filter(
    (c) => c.accessPosture === 'manual_curator_only'
  ).length;

  return {
    sourcesAvailability: sourcesAvailable ? 'available' : 'unavailable',
    summary: {
      totalResourcesEvaluated: candidates.length,
      registeredCount,
      registeredActiveCount,
      unregisteredCount,
      manualCuratorOnlyCount,
      publicReviewCandidateCount: candidates.length - manualCuratorOnlyCount,
    },
    candidates,
  };
}

export interface CoverageRoadmapTrack {
  id: string;
  priority: 'high' | 'medium' | 'standard';
  area: string;
  gapSummary: string;
  recommendedAction: string;
  targetActionRoute: 'sources' | 'opportunities' | 'moderation';
}

export function buildCoverageExpansionRoadmap(
  coverage: CatalogueCoverageAuditReport,
  onboarding: SourceOnboardingAnalysis
): CoverageRoadmapTrack[] {
  const tracks: CoverageRoadmapTrack[] = [];

  if (coverage.zeroPublishedCategories.length > 0) {
    tracks.push({
      id: 'zero-published-categories',
      priority: 'high',
      area: `Zero-coverage categories (${coverage.zeroPublishedCategories.length}/13)`,
      gapSummary: `Categories with zero live published openings: ${coverage.zeroPublishedCategories.join(', ')}.`,
      recommendedAction:
        'Prioritize official source onboarding and verified manual/ingestion curation across uncovered categories before promoting public hubs.',
      targetActionRoute: 'sources',
    });
  }

  const zeroOrThinSegments = coverage.segments.filter(
    (s) => s.key !== 'non_official_sources' && s.gapStatus !== 'covered'
  );
  if (zeroOrThinSegments.length > 0) {
    tracks.push({
      id: 'under-covered-segments',
      priority: 'high',
      area: `Under-covered student tracks (${zeroOrThinSegments.length})`,
      gapSummary: zeroOrThinSegments
        .slice(0, 6)
        .map((s) => `${s.label}: ${s.published} published`)
        .join('; '),
      recommendedAction:
        'Use the unregistered official portals in Source Onboarding Intelligence (ISRO/IIRS, DRDO/RAC, BARC, IIT/IISER/ICTS, NATS, NAPS, NSP, C4GT, Forage) to close segment gaps.',
      targetActionRoute: 'sources',
    });
  }

  if (coverage.zeroPublishedStages.length > 0) {
    tracks.push({
      id: 'stage-coverage-gaps',
      priority: 'medium',
      area: `Uncovered academic stages (${coverage.zeroPublishedStages.length}/6)`,
      gapSummary: `Stages with zero live opportunities: ${coverage.zeroPublishedStages.join(', ')}.`,
      recommendedAction:
        'Add first/second-year open-source, developer program, simulation, and scholarship listings so early-college students see verified matches.',
      targetActionRoute: 'opportunities',
    });
  }

  const highMetadataGaps = coverage.missingFields.filter((g) => g.totalAffected > 0);
  if (highMetadataGaps.length > 0) {
    tracks.push({
      id: 'metadata-hygiene',
      priority: highMetadataGaps.some((g) => g.severity === 'high' && g.publishedAffected > 0)
        ? 'high'
        : 'medium',
      area: 'Catalogue metadata & verification hygiene',
      gapSummary: highMetadataGaps
        .slice(0, 4)
        .map((g) => `${g.label}: ${g.publishedAffected} published / ${g.totalAffected} total`)
        .join('; '),
      recommendedAction:
        'Resolve missing branch, batch, deadline, compensation, and verification evidence directly in Opportunity CMS.',
      targetActionRoute: 'opportunities',
    });
  }

  if (onboarding.sourcesAvailability === 'available' && onboarding.summary.unregisteredCount > 0) {
    tracks.push({
      id: 'source-onboarding-queue',
      priority: 'standard',
      area: `Unregistered official portals (${onboarding.summary.unregisteredCount})`,
      gapSummary: `${onboarding.summary.unregisteredCount} of ${onboarding.summary.totalResourcesEvaluated} editorial official resources are not yet registered in Firestore /sources (${onboarding.summary.manualCuratorOnlyCount} manual curator only).`,
      recommendedAction:
        'Review unregistered candidates in Source Studio, document permission basis and robots.txt checks, and stage discoveries for moderator approval.',
      targetActionRoute: 'sources',
    });
  }

  return tracks;
}
